import { readBuffer } from '../../gpu/device';
import { Birds, DT, FlockParams, gridSize, MAX_STEER } from './model';

/**
 * Flocking on the GPU: the grid binning of Particle Life (clear → count →
 * prefix sum → scatter) followed by one steering pass that follows model.ts
 * line by line, with the same per-bird random numbers. Birds are drawn as
 * instanced triangles pointing along their velocity.
 */
const MAX_GRID = 128;
const MAX_CELLS = MAX_GRID * MAX_GRID;

const COMPUTE = /* wgsl */ `
struct Params {
  n: u32, g: u32, cells: u32, model: u32,
  r: f32, sep: f32, wa: f32, wc: f32,
  ws: f32, speed: f32, cosFov: f32, noise: f32,
  dt: f32, step: u32, own: u32, scare: u32,
  sx: f32, sy: f32, maxSteer: f32, pad: f32,
};
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> A: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> TA: array<u32>;
@group(0) @binding(3) var<storage, read_write> B: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> TB: array<u32>;
@group(0) @binding(5) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read_write> starts: array<u32>;
@group(0) @binding(7) var<storage, read_write> ID: array<u32>;

fn cellXY(p: vec2f) -> vec2u {
  let gf = f32(P.g);
  return vec2u(min(u32(p.x * gf), P.g - 1u), min(u32(p.y * gf), P.g - 1u));
}
fn cellOf(p: vec2f) -> u32 { let c = cellXY(p); return c.x * P.g + c.y; }

fn birdRand(i: u32, t: u32) -> f32 {
  var s = i * 747796405u + t * 2891336453u + 1u;
  s = s * 747796405u + 2891336453u;
  var w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  w = (w >> 22u) ^ w;
  return f32(w) / 4294967296.0;
}

@compute @workgroup_size(256) fn clear(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < P.cells) { atomicStore(&counts[id.x], 0u); }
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
// A holds the birds in their original order; B a copy sorted by grid cell, with ID[s] the original index.
@compute @workgroup_size(256) fn scatter(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= P.n) { return; }
  let p = A[i];
  let dst = atomicAdd(&counts[cellOf(p.xy)], 1u);
  B[dst] = p;
  TB[dst] = TA[i];
  ID[dst] = i;
}

fn wrapd(d: vec2f) -> vec2f { return d - round(d); }

@compute @workgroup_size(256) fn steer(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= P.n) { return; }
  let pi = A[i];
  let ti = TA[i];
  let sp = max(length(pi.zw), 1e-9);
  let hd = pi.zw / sp;
  let g = i32(P.g);
  let c0 = vec2i(cellXY(pi.xy));
  var lo = -1; var hi = 1;
  if (g < 3) { lo = 0; hi = g - 1; }
  var al = select(vec2f(0.0), hd, P.model == 1u);
  var mc = vec2f(0.0);
  var sep = vec2f(0.0);
  var m = 0u;
  let sepR = P.sep * P.r;
  for (var ox = lo; ox <= hi; ox++) {
    let gx = (c0.x + ox + g) % g;
    for (var oy = lo; oy <= hi; oy++) {
      let c = u32(gx * g + (c0.y + oy + g) % g);
      let e = starts[c + 1u];
      for (var s = starts[c]; s < e; s++) {
        if (ID[s] == i) { continue; }
        let q = B[s];
        let d = wrapd(q.xy - pi.xy);
        let dist = length(d);
        if (dist >= P.r || dist <= 0.0) { continue; }
        let hj = q.zw / max(length(q.zw), 1e-9);
        if (P.model == 1u) { al += hj; continue; }
        if (dot(d, hd) / dist < P.cosFov) { continue; }
        let same = P.own == 0u || TB[s] == ti;
        if (same) { al += hj; mc += d; m++; }
        let sr = select(P.r, sepR, same);
        if (dist < sr) { sep -= d * ((1.0 - dist / sr) / dist); }
      }
    }
  }
  let noise = birdRand(i, P.step);
  var nv: vec2f;
  if (P.model == 1u) {
    let th = atan2(al.y, al.x) + P.noise * 3.14159265 * (2.0 * noise - 1.0);
    nv = vec2f(cos(th), sin(th)) * P.speed;
  } else {
    var f = vec2f(0.0);
    if (m > 0u) {
      if (length(al) > 0.0 && P.wa != 0.0) { f += P.wa * (normalize(al) * P.speed - pi.zw); }
      if (length(mc) > 0.0 && P.wc != 0.0) { f += P.wc * (normalize(mc) * P.speed - pi.zw); }
    }
    if (length(sep) > 0.0 && P.ws != 0.0) { f += P.ws * (normalize(sep) * P.speed - pi.zw); }
    if (P.scare == 1u) {
      let d = wrapd(pi.xy - vec2f(P.sx, P.sy));
      if (length(d) < 3.0 * P.r && length(d) > 0.0) { f += 6.0 * (normalize(d) * P.speed - pi.zw); }
    }
    let fl = length(f);
    let lim = P.maxSteer * P.speed;
    if (fl > lim) { f *= lim / fl; }
    nv = pi.zw + f * P.dt;
    let turn = P.noise * 0.5 * (2.0 * noise - 1.0);
    let cs = cos(turn); let sn = sin(turn);
    nv = vec2f(nv.x * cs - nv.y * sn, nv.x * sn + nv.y * cs);
    let v = max(length(nv), 1e-9);
    let vt = min(P.speed * 1.5, max(P.speed * 0.5, v));
    nv *= vt / v;
  }
  var x = pi.xy + nv * P.dt;
  x = x - floor(x);
  x = select(x, vec2f(0.0), x >= vec2f(1.0));
  // Other invocations still read A, so the result goes to B2 and is copied back in commit.
  B2[i] = vec4f(x, nv);
}
@group(0) @binding(8) var<storage, read_write> B2: array<vec4f>;
@compute @workgroup_size(256) fn commit(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < P.n) { A[id.x] = B2[id.x]; }
}
`;

const RENDER = /* wgsl */ `
struct View { size: f32, colourBy: u32, pad0: f32, pad1: f32, palette: array<vec4f, 4> };
@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var<storage, read> A: array<vec4f>;
@group(0) @binding(2) var<storage, read> TA: array<u32>;
struct VO { @builtin(position) pos: vec4f, @location(0) col: vec3f };
fn hue(h: f32) -> vec3f {
  let k = vec3f(0.0, 2.0 / 3.0, 1.0 / 3.0);
  return clamp(abs(fract(vec3f(h) + k) * 6.0 - 3.0) - 1.0, vec3f(0.0), vec3f(1.0)) * 0.75 + 0.25;
}
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) i: u32) -> VO {
  let p = A[i];
  let h = p.zw / max(length(p.zw), 1e-9);
  let side = vec2f(-h.y, h.x);
  var local: vec2f;
  if (vi == 0u) { local = h * 1.6; } else if (vi == 1u) { local = -h + side * 0.75; } else { local = -h - side * 0.75; }
  let w = p.xy + local * V.size;
  var o: VO;
  o.pos = vec4f(w.x * 2.0 - 1.0, 1.0 - w.y * 2.0, 0.0, 1.0);
  if (V.colourBy == 0u) { o.col = hue(atan2(h.y, h.x) / 6.2831853 + 0.5); } else { o.col = V.palette[TA[i] % 4u].rgb; }
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f { return vec4f(i.col, 1.0); }
`;

export class GpuFlock {
  n = 0;
  private A!: GPUBuffer;
  private TA!: GPUBuffer;
  private B!: GPUBuffer;
  private TB!: GPUBuffer;
  private ID!: GPUBuffer;
  private B2!: GPUBuffer;
  private counts: GPUBuffer;
  private starts: GPUBuffer;
  private params: GPUBuffer;
  private viewBuf: GPUBuffer;
  private layout: GPUBindGroupLayout;
  private pipes: Record<'clear' | 'count' | 'scan' | 'scatter' | 'steer' | 'commit', GPUComputePipeline>;
  private render: GPURenderPipeline;
  private bind!: GPUBindGroup;
  private renderBind!: GPUBindGroup;
  private ctx: GPUCanvasContext;
  private cells = 1;
  private p!: FlockParams;
  steps = 0;
  scare: [number, number] | null = null;
  private reading = false;

  constructor(private device: GPUDevice, private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('webgpu');
    if (!ctx) throw new Error('No WebGPU canvas context');
    this.ctx = ctx;
    const format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device, format, alphaMode: 'opaque' });
    const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    this.counts = device.createBuffer({ size: (MAX_CELLS + 1) * 4, usage: S });
    this.starts = device.createBuffer({ size: (MAX_CELLS + 1) * 4, usage: S });
    this.params = device.createBuffer({ size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.viewBuf = device.createBuffer({ size: 16 + 4 * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const st = (binding: number, type: GPUBufferBindingType = 'storage'): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } });
    this.layout = device.createBindGroupLayout({ entries: [st(0, 'uniform'), st(1), st(2), st(3), st(4), st(5), st(6), st(7), st(8)] });
    const module = device.createShaderModule({ code: COMPUTE });
    const pl = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    const mk = (entryPoint: string) => device.createComputePipeline({ layout: pl, compute: { module, entryPoint } });
    this.pipes = { clear: mk('clear'), count: mk('count'), scan: mk('scan'), scatter: mk('scatter'), steer: mk('steer'), commit: mk('commit') };
    const rmod = device.createShaderModule({ code: RENDER });
    this.render = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: rmod, entryPoint: 'vs' },
      fragment: { module: rmod, entryPoint: 'fs', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });
  }

  setBirds(b: Birds): void {
    const n = b.x.length, d = this.device;
    if (n !== this.n || !this.A) {
      for (const x of [this.A, this.TA, this.B, this.TB, this.ID, this.B2]) x?.destroy();
      const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
      this.A = d.createBuffer({ size: n * 16, usage: S });
      this.TA = d.createBuffer({ size: n * 4, usage: S });
      this.B = d.createBuffer({ size: n * 16, usage: S });
      this.TB = d.createBuffer({ size: n * 4, usage: S });
      this.ID = d.createBuffer({ size: n * 4, usage: S });
      this.B2 = d.createBuffer({ size: n * 16, usage: S });
      this.n = n;
      this.bind = d.createBindGroup({
        layout: this.layout,
        entries: [this.params, this.A, this.TA, this.B, this.TB, this.counts, this.starts, this.ID, this.B2].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
      this.renderBind = d.createBindGroup({
        layout: this.render.getBindGroupLayout(0),
        entries: [this.viewBuf, this.A, this.TA].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
    }
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) a.set([b.x[i], b.y[i], b.vx[i], b.vy[i]], i * 4);
    d.queue.writeBuffer(this.A, 0, a);
    d.queue.writeBuffer(this.TA, 0, Uint32Array.from(b.type));
    this.steps = 0;
  }

  setParams(p: FlockParams): void { this.p = p; }

  private writeParams(): void {
    const p = this.p;
    const g = Math.min(MAX_GRID, gridSize(p.r));
    this.cells = g * g;
    const buf = new ArrayBuffer(80);
    const u = new Uint32Array(buf), f = new Float32Array(buf);
    u[0] = this.n; u[1] = g; u[2] = this.cells; u[3] = p.model === 'vicsek' ? 1 : 0;
    f[4] = p.r; f[5] = p.sep; f[6] = p.wAlign; f[7] = p.wCohesion;
    f[8] = p.wSeparation; f[9] = p.speed; f[10] = Math.cos((Math.min(360, p.fov) / 2) * Math.PI / 180); f[11] = p.noise;
    f[12] = DT; u[13] = this.steps; u[14] = p.ownKind ? 1 : 0; u[15] = this.scare ? 1 : 0;
    f[16] = this.scare?.[0] ?? 0; f[17] = this.scare?.[1] ?? 0; f[18] = MAX_STEER;
    this.device.queue.writeBuffer(this.params, 0, buf);
  }

  step(count: number): void {
    if (!this.n || !this.p) return;
    const wgN = Math.ceil(this.n / 256);
    // The step number feeds the random numbers, so each step is its own submit with fresh parameters.
    for (let s = 0; s < count; s++) {
      this.writeParams();
      const enc = this.device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setBindGroup(0, this.bind);
      pass.setPipeline(this.pipes.clear); pass.dispatchWorkgroups(Math.ceil(this.cells / 256));
      pass.setPipeline(this.pipes.count); pass.dispatchWorkgroups(wgN);
      pass.setPipeline(this.pipes.scan); pass.dispatchWorkgroups(1);
      pass.setPipeline(this.pipes.scatter); pass.dispatchWorkgroups(wgN);
      pass.setPipeline(this.pipes.steer); pass.dispatchWorkgroups(wgN);
      pass.setPipeline(this.pipes.commit); pass.dispatchWorkgroups(wgN);
      pass.end();
      this.device.queue.submit([enc.finish()]);
      this.steps++;
    }
  }

  draw(size: number, colourBy: 'heading' | 'species', palette: [number, number, number][]): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr)), hh = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== hh) { this.canvas.width = w; this.canvas.height = hh; }
    const buf = new ArrayBuffer(16 + 4 * 16);
    const f = new Float32Array(buf);
    f[0] = size;
    new Uint32Array(buf, 4, 1)[0] = colourBy === 'heading' ? 0 : 1;
    palette.slice(0, 4).forEach((c, i) => f.set([c[0] / 255, c[1] / 255, c[2] / 255, 1], 4 + i * 4));
    this.device.queue.writeBuffer(this.viewBuf, 0, buf);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0.035, g: 0.04, b: 0.07, a: 1 } }],
    });
    if (this.n) {
      pass.setPipeline(this.render);
      pass.setBindGroup(0, this.renderBind);
      pass.draw(3, this.n);
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  async read(): Promise<Float32Array | null> {
    if (this.reading || !this.n) return null;
    this.reading = true;
    try { return new Float32Array(await readBuffer(this.device, this.A, this.n * 16)); } finally { this.reading = false; }
  }

  destroy(): void {
    for (const b of [this.A, this.TA, this.B, this.TB, this.ID, this.B2, this.counts, this.starts, this.params, this.viewBuf]) b?.destroy();
  }
}
