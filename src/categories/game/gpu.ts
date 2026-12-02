import { DT, frictionFactor, gridSize, MAX_COLOURS, Particles, PALETTE } from '../particles/model';
import { tileCounts } from '../particles/gpu';
import { AMMO, FOOD, HAZARD, MAX_BULLETS, SHIP, WorldSpec } from './world';

/**
 * The Particle Life GPU step from ../particles/gpu.ts, extended for the game:
 *
 * - The ship acts like one extra, very strong particle. Each colour feels it
 *   through its own entry of a "ship column" (which the seasons change), so
 *   hazards hunt the ship in a storm and shy away from it when it is calm.
 * - Bullets act like particles of the ammo colour: every particle feels them
 *   through the ammo column of the attraction matrix. A bullet that touches a
 *   hazard destroys it.
 * - A particle touching the ship is eaten (food, ammo) or bites (hazard).
 * - Eaten and destroyed particles respawn at once somewhere out of sight, at a
 *   position hashed from the map seed, the step and the slot, so the number of
 *   particles of each colour never changes.
 *
 * Events are counted with atomics into a small buffer that only ever grows;
 * the CPU reads it back every frame and works with the differences.
 */

const MAX_GRID = 100;
const MAX_CELLS = MAX_GRID * MAX_GRID;
/**
 * counters: [bites, food, ammo, kills, tick, pad×3, then per bullet slot the uid of the last bullet
 * in that slot that hit something]. A bullet destroys exactly one hazard: the first one to raise its
 * slot to the bullet's uid with atomicMax wins, and from then on the bullet is spent.
 */
const C_TICK = 4;
const C_HITS = 8;
const COUNTERS = C_HITS + MAX_BULLETS;

const COMPUTE = /* wgsl */ `
struct Params { n: u32, k: u32, g: u32, cells: u32, r: f32, beta: f32, force: f32, fric: f32, dt: f32, p0: f32, p1: f32, p2: f32 };
struct Game {
  ship: vec4f,      // x, y, reach (world units), contact radius
  misc: vec4f,      // ship pull, bullet radius, respawn exclusion radius, ship alive (1/0)
  info: vec4u,      // seed, bullet count, unused, unused
  react: array<vec4f, 2>,
  bullets: array<vec4f, ${MAX_BULLETS}>, // x, y, slot, uid (bits of a u32)
};
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> A: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> TA: array<u32>;
@group(0) @binding(3) var<storage, read_write> B: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> TB: array<u32>;
@group(0) @binding(5) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read_write> starts: array<u32>;
@group(0) @binding(7) var<storage, read> M: array<f32>;
@group(0) @binding(8) var<storage, read_write> C: array<atomic<u32>>;
@group(0) @binding(9) var<uniform> G: Game;

fn cellXY(p: vec2f) -> vec2u {
  let gf = f32(P.g);
  return vec2u(min(u32(p.x * gf), P.g - 1u), min(u32(p.y * gf), P.g - 1u));
}
fn cellOf(p: vec2f) -> u32 { let c = cellXY(p); return c.x * P.g + c.y; }

@compute @workgroup_size(256) fn clear(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < P.cells) { atomicStore(&counts[id.x], 0u); }
  if (id.x == 0u) { atomicAdd(&C[${C_TICK}u], 1u); }
}

@compute @workgroup_size(256) fn count(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.n) { return; }
  atomicAdd(&counts[cellOf(A[id.x].xy)], 1u);
}

var<workgroup> part: array<u32, 256>;
@compute @workgroup_size(256) fn scan(@builtin(local_invocation_id) lid: vec3u) {
  let t = lid.x;
  let per = (P.cells + 255u) / 256u;
  let a = min(t * per, P.cells);
  let b = min(a + per, P.cells);
  var s = 0u;
  for (var c = a; c < b; c++) { s += atomicLoad(&counts[c]); }
  part[t] = s;
  workgroupBarrier();
  if (t == 0u) {
    var acc = 0u;
    for (var j = 0u; j < 256u; j++) { let v = part[j]; part[j] = acc; acc += v; }
    starts[P.cells] = acc;
  }
  workgroupBarrier();
  var acc = part[t];
  for (var c = a; c < b; c++) {
    let v = atomicLoad(&counts[c]);
    starts[c] = acc;
    atomicStore(&counts[c], acc);
    acc += v;
  }
}

@compute @workgroup_size(256) fn scatter(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= P.n) { return; }
  let p = A[i];
  let dst = atomicAdd(&counts[cellOf(p.xy)], 1u);
  B[dst] = p;
  TB[dst] = TA[i];
}

fn curve(rn: f32, a: f32) -> f32 {
  if (rn < P.beta) { return rn / P.beta - 1.0; }
  return a * (1.0 - abs(2.0 * rn - 1.0 - P.beta) / (1.0 - P.beta));
}

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn unit(h: u32) -> f32 { return f32(h >> 8u) / 16777216.0; }

fn wrapd(d: vec2f) -> vec2f { return d - round(d); }

/** A fresh position for a particle that was eaten or destroyed: random, but never in view of the ship. */
fn respawn(i: u32) -> vec2f {
  let h = pcg(G.info.x ^ pcg(atomicLoad(&C[${C_TICK}u]) * 1664525u + i));
  var x = vec2f(unit(h), unit(pcg(h)));
  if (length(wrapd(x - G.ship.xy)) < G.misc.z) { x = fract(x + vec2f(0.5, 0.5)); }
  return x;
}

fn react(t: u32) -> f32 { return G.react[t / 4u][t % 4u]; }

@compute @workgroup_size(256) fn forces(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= P.n) { return; }
  let pi = B[i];
  let ti = TB[i];
  let row = ti * P.k;
  let g = i32(P.g);
  let c0 = vec2i(cellXY(pi.xy));
  var lo = -1;
  var hi = 1;
  if (g < 3) { lo = 0; hi = g - 1; }
  var f = vec2f(0.0);
  for (var ox = lo; ox <= hi; ox++) {
    let gx = (c0.x + ox + g) % g;
    for (var oy = lo; oy <= hi; oy++) {
      let c = u32(gx * g + (c0.y + oy + g) % g);
      let e = starts[c + 1u];
      for (var s = starts[c]; s < e; s++) {
        if (s == i) { continue; }
        let d = wrapd(B[s].xy - pi.xy);
        let dist = length(d);
        if (dist > 0.0 && dist < P.r) {
          f += d / dist * curve(dist / P.r, M[row + TB[s]]);
        }
      }
    }
  }

  // Bullets are ammo-coloured particles: everyone feels them through the ammo column.
  let ammoEntry = M[row + ${AMMO}u];
  var shot = 0u;
  for (var b = 0u; b < G.info.y; b++) {
    let bl = G.bullets[b];
    let slot = ${C_HITS}u + u32(bl.z);
    let uid = bitcast<u32>(bl.w);
    if (atomicLoad(&C[slot]) >= uid) { continue; } // already spent
    let d = wrapd(bl.xy - pi.xy);
    let dist = length(d);
    if (dist > 0.0 && dist < P.r) { f += d / dist * curve(dist / P.r, ammoEntry) * 3.0; }
    if (ti == ${HAZARD}u && dist < G.misc.y && shot == 0u) {
      if (atomicMax(&C[slot], uid) < uid) { shot = 1u; }
    }
  }

  // The ship: a strong, long-range pull or push that the seasons change, with no repulsive core.
  var eaten = false;
  if (G.misc.w > 0.5) {
    let d = wrapd(G.ship.xy - pi.xy);
    let dist = length(d);
    if (dist > 0.0 && dist < G.ship.z) {
      f += d / dist * react(ti) * G.misc.x * (1.0 - dist / G.ship.z);
    }
    if (dist < G.ship.w) {
      if (ti == ${HAZARD}u) { atomicAdd(&C[0], 1u); eaten = true; }
      else if (ti == ${FOOD}u) { atomicAdd(&C[1], 1u); eaten = true; }
      else if (ti == ${AMMO}u) { atomicAdd(&C[2], 1u); eaten = true; }
    }
  }
  if (shot > 0u) {
    atomicAdd(&C[3], 1u);
    eaten = true;
  }

  if (eaten) {
    A[i] = vec4f(respawn(i), 0.0, 0.0);
  } else {
    let v = pi.zw * P.fric + f * (P.r * P.force * P.dt);
    var x = pi.xy + v * P.dt;
    x = x - floor(x);
    x = select(x, vec2f(0.0), x >= vec2f(1.0));
    A[i] = vec4f(x, v);
  }
  TA[i] = ti;
}
`;

const RENDER = /* wgsl */ `
struct View { centre: vec2f, scale: vec2f, size: vec2f, pad: vec2f, tiles: vec4u, palette: array<vec4f, 8> };
@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var<storage, read> A: array<vec4f>;
@group(0) @binding(2) var<storage, read> TA: array<u32>;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec3f, @location(2) glow: f32 };
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) inst: u32) -> VO {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let n = arrayLength(&TA);
  let i = inst % n;
  let copy = inst / n;
  let tile = vec2f(f32(copy % V.tiles.z) - f32(V.tiles.x), f32(copy / V.tiles.z) - f32(V.tiles.y));
  let t = TA[i];
  // Hazards, food and ammo get a soft halo so they read at a glance; wildlife stays plain.
  var glow = 0.0;
  if (t <= 2u) { glow = 1.0; }
  let c = corners[vi] * (1.0 + glow);
  var d = A[i].xy - V.centre;
  d = d - round(d) + tile;
  let ndc = d * V.scale * vec2f(1.0, -1.0) + c * V.size;
  var o: VO;
  o.pos = vec4f(ndc, 0.0, 1.0);
  o.uv = c;
  o.col = V.palette[t % 8u].rgb;
  o.glow = glow;
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let r2 = dot(i.uv, i.uv);
  if (r2 > (1.0 + i.glow) * (1.0 + i.glow)) { discard; }
  let core = 1.0 - smoothstep(0.55, 1.0, r2);
  let halo = i.glow * 0.22 * (1.0 - smoothstep(0.0, 4.0, r2));
  let a = max(core, halo);
  return vec4f(i.col * a, a);
}
`;

export interface Camera { cx: number; cy: number; zoom: number; dot: number }
export interface GpuBullet { x: number; y: number; slot: number; uid: number }
/** `spent[slot]` is the uid of the last bullet fired from that slot that has hit something. */
export interface Counters { bites: number; food: number; ammo: number; kills: number; tick: number; spent: number[] }

/** GPU time per stage, in milliseconds, from timestamp queries (one simulation step and one frame's drawing). */
export interface StageTimes { binning: number; forces: number; render: number }

const STAGES = 3;

export class GameGpu {
  n = 0;
  /** When on, the first step of each batch and the drawing are timed with timestamp queries (where supported). */
  profiling = false;
  readonly canTime: boolean;
  private query: GPUQuerySet | null = null;
  private queryResolve: GPUBuffer | null = null;
  private queryRead: GPUBuffer | null = null;
  private queryReading = false;
  private queryPending = false;
  lastTimes: StageTimes | null = null;
  private A!: GPUBuffer;
  private TA!: GPUBuffer;
  private B!: GPUBuffer;
  private TB!: GPUBuffer;
  private counts: GPUBuffer;
  private starts: GPUBuffer;
  private matrix: GPUBuffer;
  private params: GPUBuffer;
  private game: GPUBuffer;
  private counters: GPUBuffer;
  private viewBuf: GPUBuffer;
  private layout: GPUBindGroupLayout;
  private pipes: Record<'clear' | 'count' | 'scan' | 'scatter' | 'forces', GPUComputePipeline>;
  private render: GPURenderPipeline;
  private bind!: GPUBindGroup;
  private renderBind!: GPUBindGroup;
  private ctx: GPUCanvasContext;
  private format: GPUTextureFormat;
  private cells = 1;
  private k = 1;
  private reading = false;
  private staging: GPUBuffer;

  constructor(private device: GPUDevice, private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('webgpu');
    if (!ctx) throw new Error('No WebGPU canvas context');
    this.ctx = ctx;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device, format: this.format, alphaMode: 'opaque' });

    const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    const U = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    this.counts = device.createBuffer({ size: (MAX_CELLS + 1) * 4, usage: S });
    this.starts = device.createBuffer({ size: (MAX_CELLS + 1) * 4, usage: S });
    this.matrix = device.createBuffer({ size: MAX_COLOURS * MAX_COLOURS * 4, usage: S });
    this.params = device.createBuffer({ size: 48, usage: U });
    this.game = device.createBuffer({ size: 16 * 5 + 16 * MAX_BULLETS, usage: U });
    this.counters = device.createBuffer({ size: COUNTERS * 4, usage: S });
    this.staging = device.createBuffer({ size: COUNTERS * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    this.viewBuf = device.createBuffer({ size: 48 + 8 * 16, usage: U });
    this.canTime = device.features.has('timestamp-query');
    if (this.canTime) {
      this.query = device.createQuerySet({ type: 'timestamp', count: STAGES * 2 });
      this.queryResolve = device.createBuffer({ size: STAGES * 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
      this.queryRead = device.createBuffer({ size: STAGES * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    }

    const st = (binding: number, type: GPUBufferBindingType = 'storage'): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } });
    this.layout = device.createBindGroupLayout({
      entries: [st(0, 'uniform'), st(1), st(2), st(3), st(4), st(5), st(6), st(7, 'read-only-storage'), st(8), st(9, 'uniform')],
    });
    const module = device.createShaderModule({ code: COMPUTE });
    const pl = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    const mk = (entryPoint: string) => device.createComputePipeline({ layout: pl, compute: { module, entryPoint } });
    this.pipes = { clear: mk('clear'), count: mk('count'), scan: mk('scan'), scatter: mk('scatter'), forces: mk('forces') };

    const rmod = device.createShaderModule({ code: RENDER });
    this.render = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: rmod, entryPoint: 'vs' },
      fragment: {
        module: rmod, entryPoint: 'fs',
        targets: [{ format: this.format, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }],
      },
      primitive: { topology: 'triangle-list' },
    });
  }

  /** Uploads a new world: its starting particles and its fixed parameters. Resets the event counters. */
  load(p: Particles, w: WorldSpec): void {
    const n = p.x.length;
    const d = this.device;
    if (n !== this.n || !this.A) {
      for (const b of [this.A, this.TA, this.B, this.TB]) b?.destroy();
      const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
      this.A = d.createBuffer({ size: n * 16, usage: S });
      this.TA = d.createBuffer({ size: n * 4, usage: S });
      this.B = d.createBuffer({ size: n * 16, usage: S });
      this.TB = d.createBuffer({ size: n * 4, usage: S });
      this.n = n;
      this.bind = d.createBindGroup({
        layout: this.layout,
        entries: [this.params, this.A, this.TA, this.B, this.TB, this.counts, this.starts, this.matrix, this.counters, this.game].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
      this.renderBind = d.createBindGroup({
        layout: this.render.getBindGroupLayout(0),
        entries: [this.viewBuf, this.A, this.TA].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
    }
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { a[i * 4] = p.x[i]; a[i * 4 + 1] = p.y[i]; }
    d.queue.writeBuffer(this.A, 0, a);
    d.queue.writeBuffer(this.TA, 0, Uint32Array.from(p.type));
    d.queue.writeBuffer(this.counters, 0, new Uint32Array(COUNTERS));

    const g = Math.min(MAX_GRID, gridSize(w.r));
    this.cells = g * g;
    this.k = w.k;
    const buf = new ArrayBuffer(48);
    const u = new Uint32Array(buf), f = new Float32Array(buf);
    u[0] = n; u[1] = w.k; u[2] = g; u[3] = this.cells;
    f[4] = w.r; f[5] = w.beta; f[6] = w.force; f[7] = frictionFactor(w.friction); f[8] = DT;
    d.queue.writeBuffer(this.params, 0, buf);
  }

  /** Per-frame inputs: the current matrix and ship reactions, the ship and the bullets. */
  setFrame(w: WorldSpec, matrix: number[], ship: number[], sx: number, sy: number, alive: boolean, bullets: GpuBullet[], exclusion: number): void {
    const m = new Float32Array(MAX_COLOURS * MAX_COLOURS);
    m.set(matrix.slice(0, this.k * this.k));
    this.device.queue.writeBuffer(this.matrix, 0, m);
    const buf = new ArrayBuffer(16 * 5 + 16 * MAX_BULLETS);
    const f = new Float32Array(buf), u = new Uint32Array(buf);
    f.set([sx, sy, SHIP.reach * w.r, SHIP.radius, SHIP.pull, SHIP.bulletRadius, exclusion, alive ? 1 : 0]);
    u[8] = w.seed >>> 0; u[9] = Math.min(MAX_BULLETS, bullets.length);
    f.set(ship.slice(0, 8), 12);
    bullets.slice(0, MAX_BULLETS).forEach((b, i) => { f.set([b.x, b.y, b.slot], 20 + i * 4); u[23 + i * 4] = b.uid >>> 0; });
    this.device.queue.writeBuffer(this.game, 0, buf);
  }

  step(count: number): void {
    if (!this.n || count <= 0) return;
    const enc = this.device.createCommandEncoder();
    const wgN = Math.ceil(this.n / 256), wgC = Math.ceil(this.cells / 256);
    const timed = this.profiling && !!this.query && !this.queryReading;
    const binning = (pass: GPUComputePassEncoder) => {
      pass.setPipeline(this.pipes.clear); pass.dispatchWorkgroups(wgC);
      pass.setPipeline(this.pipes.count); pass.dispatchWorkgroups(wgN);
      pass.setPipeline(this.pipes.scan); pass.dispatchWorkgroups(1);
      pass.setPipeline(this.pipes.scatter); pass.dispatchWorkgroups(wgN);
    };
    const forces = (pass: GPUComputePassEncoder) => { pass.setPipeline(this.pipes.forces); pass.dispatchWorkgroups(wgN); };
    let from = 0;
    if (timed) {
      // The first step runs as two separately timed passes; the rest of the batch as usual.
      const a = enc.beginComputePass({ timestampWrites: { querySet: this.query!, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } });
      a.setBindGroup(0, this.bind); binning(a); a.end();
      const b = enc.beginComputePass({ timestampWrites: { querySet: this.query!, beginningOfPassWriteIndex: 2, endOfPassWriteIndex: 3 } });
      b.setBindGroup(0, this.bind); forces(b); b.end();
      this.queryPending = true;
      from = 1;
    }
    if (from < count) {
      const pass = enc.beginComputePass();
      pass.setBindGroup(0, this.bind);
      for (let s = from; s < count; s++) { binning(pass); forces(pass); }
      pass.end();
    }
    this.device.queue.submit([enc.finish()]);
  }

  /** Resolves the timestamps written this frame and reads them back in the background. */
  private collectTimes(enc: GPUCommandEncoder): (() => void) | null {
    if (!this.query || !this.queryResolve || !this.queryRead || !this.queryPending || this.queryReading) return null;
    enc.resolveQuerySet(this.query, 0, STAGES * 2, this.queryResolve, 0);
    enc.copyBufferToBuffer(this.queryResolve, 0, this.queryRead, 0, STAGES * 16);
    this.queryPending = false;
    this.queryReading = true;
    const read = this.queryRead;
    return () => {
      read.mapAsync(GPUMapMode.READ).then(() => {
        const t = new BigInt64Array(read.getMappedRange().slice(0));
        read.unmap();
        const ms = (i: number) => Math.max(0, Number(t[i * 2 + 1] - t[i * 2])) / 1e6;
        this.lastTimes = { binning: ms(0), forces: ms(1), render: ms(2) };
      }).catch(() => { /* device lost or page closed */ }).finally(() => { this.queryReading = false; });
    };
  }

  /** Average grid cell occupancy, for estimating how many particle pairs the force pass checks. */
  get gridCells(): number { return this.cells; }

  /** The running totals of game events, or null while the previous read is still in flight. */
  async readCounters(): Promise<Counters | null> {
    if (this.reading) return null;
    this.reading = true;
    try {
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.counters, 0, this.staging, 0, COUNTERS * 4);
      this.device.queue.submit([enc.finish()]);
      await this.staging.mapAsync(GPUMapMode.READ);
      const c = new Uint32Array(this.staging.getMappedRange().slice(0));
      this.staging.unmap();
      return { bites: c[0], food: c[1], ammo: c[2], kills: c[3], tick: c[C_TICK], spent: Array.from(c.subarray(C_HITS, C_HITS + MAX_BULLETS)) };
    } catch {
      return null;
    } finally {
      this.reading = false;
    }
  }

  draw(v: Camera, background: [number, number, number]): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr)), hgt = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== hgt) { this.canvas.width = w; this.canvas.height = hgt; }
    const base = Math.min(w, hgt) * v.zoom;
    const [tx, ty] = tileCounts(w, hgt, base);
    const buf = new ArrayBuffer(48 + 8 * 16);
    const data = new Float32Array(buf);
    data.set([v.cx, v.cy, (2 * base) / w, (2 * base) / hgt, (2 * v.dot * dpr) / w, (2 * v.dot * dpr) / hgt, 0, 0]);
    new Uint32Array(buf, 32, 4).set([tx, ty, 2 * tx + 1, 0]);
    PALETTE.forEach((c, i) => data.set([c[0] / 255, c[1] / 255, c[2] / 255, 1], 12 + i * 4));
    this.device.queue.writeBuffer(this.viewBuf, 0, buf);
    const enc = this.device.createCommandEncoder();
    const timed = this.queryPending && !this.queryReading && !!this.query;
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: background[0], g: background[1], b: background[2], a: 1 } }],
      ...(timed ? { timestampWrites: { querySet: this.query!, beginningOfPassWriteIndex: 4, endOfPassWriteIndex: 5 } } : {}),
    });
    if (this.n) {
      pass.setPipeline(this.render);
      pass.setBindGroup(0, this.renderBind);
      pass.draw(6, this.n * (2 * tx + 1) * (2 * ty + 1));
    }
    pass.end();
    const after = timed ? this.collectTimes(enc) : null;
    this.device.queue.submit([enc.finish()]);
    after?.();
  }

  /** Milliseconds until the GPU has finished everything submitted so far (whole-frame GPU latency). */
  async drain(): Promise<number> {
    const t0 = performance.now();
    await this.device.queue.onSubmittedWorkDone();
    return performance.now() - t0;
  }

  destroy(): void {
    for (const b of [this.A, this.TA, this.B, this.TB, this.counts, this.starts, this.matrix, this.params, this.game, this.counters, this.staging, this.viewBuf, this.queryResolve, this.queryRead]) b?.destroy();
    this.query?.destroy();
  }
}
