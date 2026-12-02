import { readBuffer } from '../../gpu/device';
import { DT, frictionFactor, gridSize, MAX_COLOURS, Particles, PALETTE, PLParams } from './model';

/**
 * Particle Life on the GPU. Every step is five compute dispatches:
 *   clear → count particles per grid cell → prefix-sum the counts →
 *   scatter particles into cell order → sum forces from the 3×3 nearby cells and integrate.
 * Grid cells are at least one interaction radius wide, so each particle only
 * looks at its neighbours, and the cost grows with n rather than n².
 * Rendering draws one instanced disc per particle straight from the state buffer.
 */

const MAX_GRID = 100;
const MAX_CELLS = MAX_GRID * MAX_GRID;

const COMPUTE = /* wgsl */ `
struct Params { n: u32, k: u32, g: u32, cells: u32, r: f32, beta: f32, force: f32, fric: f32, dt: f32, p0: f32, p1: f32, p2: f32 };
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> A: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> TA: array<u32>;
@group(0) @binding(3) var<storage, read_write> B: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> TB: array<u32>;
@group(0) @binding(5) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read_write> starts: array<u32>;
@group(0) @binding(7) var<storage, read> M: array<f32>;

fn cellXY(p: vec2f) -> vec2u {
  let gf = f32(P.g);
  return vec2u(min(u32(p.x * gf), P.g - 1u), min(u32(p.y * gf), P.g - 1u));
}
fn cellOf(p: vec2f) -> u32 { let c = cellXY(p); return c.x * P.g + c.y; }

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
    atomicStore(&counts[c], acc); // becomes the write cursor for scatter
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

@compute @workgroup_size(256) fn forces(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= P.n) { return; }
  let pi = B[i];
  let row = TB[i] * P.k;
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
        var d = B[s].xy - pi.xy;
        d = d - round(d);
        let dist = length(d);
        if (dist > 0.0 && dist < P.r) {
          f += d / dist * curve(dist / P.r, M[row + TB[s]]);
        }
      }
    }
  }
  let v = pi.zw * P.fric + f * (P.r * P.force * P.dt);
  var x = pi.xy + v * P.dt;
  x = x - floor(x);
  x = select(x, vec2f(0.0), x >= vec2f(1.0));
  A[i] = vec4f(x, v);
  TA[i] = TB[i];
}
`;

const RENDER = /* wgsl */ `
// tiles = (copies to each side in x, in y, copies per row, unused): the torus repeats to fill wide windows.
struct View { centre: vec2f, scale: vec2f, size: vec2f, pad: vec2f, tiles: vec4u, palette: array<vec4f, 8> };
@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var<storage, read> A: array<vec4f>;
@group(0) @binding(2) var<storage, read> TA: array<u32>;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec3f };
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) inst: u32) -> VO {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let n = arrayLength(&TA);
  let i = inst % n;
  let copy = inst / n;
  let tile = vec2f(f32(copy % V.tiles.z) - f32(V.tiles.x), f32(copy / V.tiles.z) - f32(V.tiles.y));
  let c = corners[vi];
  var d = A[i].xy - V.centre;
  d = d - round(d) + tile;
  let ndc = d * V.scale * vec2f(1.0, -1.0) + c * V.size;
  var o: VO;
  o.pos = vec4f(ndc, 0.0, 1.0);
  o.uv = c;
  o.col = V.palette[TA[i] % 8u].rgb;
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let r2 = dot(i.uv, i.uv);
  if (r2 > 1.0) { discard; }
  let a = 1.0 - smoothstep(0.55, 1.0, r2);
  return vec4f(i.col * a, a);
}
`;

/** How many extra copies of the unit torus are needed on each side to cover a w×h view at `base` pixels per world width. */
export function tileCounts(w: number, h: number, base: number): [number, number] {
  return [Math.min(8, Math.ceil(Math.max(0, w / base - 1) / 2)), Math.min(8, Math.ceil(Math.max(0, h / base - 1) / 2))];
}

export interface ViewState {
  /** World point at the centre of the canvas. */
  cx: number;
  cy: number;
  zoom: number;
  /** Dot radius in CSS pixels. */
  dot: number;
}

export class GpuParticles {
  n = 0;
  private A!: GPUBuffer;
  private TA!: GPUBuffer;
  private B!: GPUBuffer;
  private TB!: GPUBuffer;
  private counts: GPUBuffer;
  private starts: GPUBuffer;
  private matrix: GPUBuffer;
  private params: GPUBuffer;
  private viewBuf: GPUBuffer;
  private layout: GPUBindGroupLayout;
  private pipes: Record<'clear' | 'count' | 'scan' | 'scatter' | 'forces', GPUComputePipeline>;
  private render: GPURenderPipeline;
  private bind!: GPUBindGroup;
  private renderBind!: GPUBindGroup;
  private ctx: GPUCanvasContext;
  private format: GPUTextureFormat;
  private cells = 1;
  private reading = false;

  constructor(private device: GPUDevice, private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('webgpu');
    if (!ctx) throw new Error('No WebGPU canvas context');
    this.ctx = ctx;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device, format: this.format, alphaMode: 'opaque' });

    const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    this.counts = device.createBuffer({ size: (MAX_CELLS + 1) * 4, usage: S });
    this.starts = device.createBuffer({ size: (MAX_CELLS + 1) * 4, usage: S });
    this.matrix = device.createBuffer({ size: MAX_COLOURS * MAX_COLOURS * 4, usage: S });
    this.params = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.viewBuf = device.createBuffer({ size: 48 + 8 * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

    const st = (binding: number, type: GPUBufferBindingType = 'storage'): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } });
    this.layout = device.createBindGroupLayout({
      entries: [st(0, 'uniform'), st(1), st(2), st(3), st(4), st(5), st(6), st(7, 'read-only-storage')],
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

  /** Uploads a fresh set of particles (replacing buffers if the count changed). */
  setParticles(p: Particles): void {
    const n = p.x.length;
    const d = this.device;
    if (n !== this.n || !this.A) {
      for (const b of [this.A, this.TA, this.B, this.TB]) b?.destroy();
      const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC | GPUBufferUsage.VERTEX;
      this.A = d.createBuffer({ size: n * 16, usage: S });
      this.TA = d.createBuffer({ size: n * 4, usage: S });
      this.B = d.createBuffer({ size: n * 16, usage: S });
      this.TB = d.createBuffer({ size: n * 4, usage: S });
      this.n = n;
      this.bind = d.createBindGroup({
        layout: this.layout,
        entries: [this.params, this.A, this.TA, this.B, this.TB, this.counts, this.starts, this.matrix].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
      this.renderBind = d.createBindGroup({
        layout: this.render.getBindGroupLayout(0),
        entries: [this.viewBuf, this.A, this.TA].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
    }
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { a[i * 4] = p.x[i]; a[i * 4 + 1] = p.y[i]; a[i * 4 + 2] = p.vx[i]; a[i * 4 + 3] = p.vy[i]; }
    d.queue.writeBuffer(this.A, 0, a);
    d.queue.writeBuffer(this.TA, 0, Uint32Array.from(p.type));
  }

  setParams(p: PLParams): void {
    const g = Math.min(MAX_GRID, gridSize(p.r));
    this.cells = g * g;
    const buf = new ArrayBuffer(48);
    const u = new Uint32Array(buf), f = new Float32Array(buf);
    u[0] = this.n; u[1] = p.k; u[2] = g; u[3] = this.cells;
    f[4] = p.r; f[5] = p.beta; f[6] = p.force; f[7] = frictionFactor(p.friction); f[8] = DT;
    this.device.queue.writeBuffer(this.params, 0, buf);
    const m = new Float32Array(MAX_COLOURS * MAX_COLOURS);
    m.set(p.matrix.slice(0, p.k * p.k));
    this.device.queue.writeBuffer(this.matrix, 0, m);
  }

  step(count: number): void {
    if (!this.n || count <= 0) return;
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setBindGroup(0, this.bind);
    const wgN = Math.ceil(this.n / 256), wgC = Math.ceil(this.cells / 256);
    for (let s = 0; s < count; s++) {
      pass.setPipeline(this.pipes.clear); pass.dispatchWorkgroups(wgC);
      pass.setPipeline(this.pipes.count); pass.dispatchWorkgroups(wgN);
      pass.setPipeline(this.pipes.scan); pass.dispatchWorkgroups(1);
      pass.setPipeline(this.pipes.scatter); pass.dispatchWorkgroups(wgN);
      pass.setPipeline(this.pipes.forces); pass.dispatchWorkgroups(wgN);
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  draw(v: ViewState, background: [number, number, number]): void {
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
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: background[0], g: background[1], b: background[2], a: 1 } }],
    });
    if (this.n) {
      pass.setPipeline(this.render);
      pass.setBindGroup(0, this.renderBind);
      pass.draw(6, this.n * (2 * tx + 1) * (2 * ty + 1));
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  /** Current velocities (for the motion readout); null if a read is already in flight. */
  async velocities(): Promise<{ vx: Float32Array; vy: Float32Array } | null> {
    if (this.reading || !this.n) return null;
    this.reading = true;
    try {
      const a = new Float32Array(await readBuffer(this.device, this.A, this.n * 16));
      const vx = new Float32Array(this.n), vy = new Float32Array(this.n);
      for (let i = 0; i < this.n; i++) { vx[i] = a[i * 4 + 2]; vy[i] = a[i * 4 + 3]; }
      return { vx, vy };
    } finally {
      this.reading = false;
    }
  }

  destroy(): void {
    for (const b of [this.A, this.TA, this.B, this.TB, this.counts, this.starts, this.matrix, this.params, this.viewBuf]) b?.destroy();
  }
}
