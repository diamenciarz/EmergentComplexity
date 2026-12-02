import { readBuffer } from '../../gpu/device';
import { HEAT_DECAY, LifeRule } from './model';

/**
 * Life-like automata on the GPU. Cells use the packed layout of model.ts
 * (state, heat, age in one u32) in two storage buffers that swap roles every
 * step; a full-screen fragment shader colours them straight from the buffer.
 */

const COMMON = /* wgsl */ `
struct Params { n: u32, birth: u32, survive: u32, vn: u32, states: u32, decay: u32, pad0: u32, pad1: u32 };
fn next_cell(v: u32, c: u32, P: Params) -> u32 {
  let s = v & 255u;
  let heat = (v >> 8u) & 255u;
  let age = v >> 16u;
  let cool = select(0u, heat - P.decay, heat > P.decay) << 8u;
  if (s == 1u) {
    if ((P.survive & (1u << c)) != 0u) { return (min(age + 1u, 65535u) << 16u) | (255u << 8u) | 1u; }
    if (P.states > 2u) { return (255u << 8u) | 2u; }
    return (255u - P.decay) << 8u;
  }
  if (s == 0u) {
    if ((P.birth & (1u << c)) != 0u) { return (255u << 8u) | 1u; }
    return cool;
  }
  return cool | select(s + 1u, 0u, s + 1u >= P.states);
}
`;

const STEP = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> src: array<u32>;
@group(0) @binding(2) var<storage, read_write> dst: array<u32>;
fn live(x: u32, y: u32) -> u32 { return select(0u, 1u, (src[y * P.n + x] & 255u) == 1u); }
@compute @workgroup_size(16, 16) fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = P.n;
  if (id.x >= n || id.y >= n) { return; }
  let x = id.x; let y = id.y;
  let xm = (x + n - 1u) % n; let xp = (x + 1u) % n;
  let ym = (y + n - 1u) % n; let yp = (y + 1u) % n;
  var c = live(xm, y) + live(xp, y) + live(x, ym) + live(x, yp);
  if (P.vn == 0u) { c = c + live(xm, ym) + live(xp, ym) + live(xm, yp) + live(xp, yp); }
  dst[y * n + x] = next_cell(src[y * n + x], c, P);
}
`;

const PAINT = /* wgsl */ `
struct Brush { cx: f32, cy: f32, r: f32, v: u32, n: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(0) @binding(0) var<uniform> B: Brush;
@group(0) @binding(1) var<storage, read_write> cells: array<u32>;
@compute @workgroup_size(16, 16) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= B.n || id.y >= B.n) { return; }
  let n = f32(B.n);
  var d = vec2f(f32(id.x), f32(id.y)) - vec2f(floor(B.cx), floor(B.cy));
  d = d - n * round(d / n);
  if (dot(d, d) <= B.r * B.r) { cells[id.y * B.n + id.x] = B.v; }
}
`;

const RENDER = /* wgsl */ `
struct View { n: u32, mode: u32, trails: u32, states: u32, ox: f32, oy: f32, zoom: f32, pad: f32 };
@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var<storage, read> cells: array<u32>;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VO {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VO;
  o.pos = vec4f(p[vi], 0.0, 1.0);
  o.uv = vec2f(p[vi].x * 0.5 + 0.5, 0.5 - p[vi].y * 0.5);
  return o;
}
${'' /* colours must match cellColour() in view.ts */}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let n = f32(V.n);
  let q = fract(vec2f(V.ox, V.oy) + i.uv / V.zoom) * n;
  let c = min(vec2u(q), vec2u(V.n - 1u));
  let v = cells[c.y * V.n + c.x];
  let s = v & 255u;
  let heat = f32((v >> 8u) & 255u) / 255.0;
  let age = f32(v >> 16u);
  let bg = vec3f(0.035, 0.04, 0.07);
  if (s == 1u) {
    if (V.mode == 1u) { return vec4f(0.93, 0.95, 1.0, 1.0); }
    let t = clamp(log2(age + 1.0) / 7.0, 0.0, 1.0);
    let young = vec3f(1.0, 0.93, 0.55);
    let mid = vec3f(0.45, 0.88, 0.75);
    let old = vec3f(0.33, 0.5, 1.0);
    let col = select(mix(mid, old, t * 2.0 - 1.0), mix(young, mid, t * 2.0), t < 0.5);
    return vec4f(col, 1.0);
  }
  if (s > 1u) {
    let f = 1.0 - f32(s - 1u) / f32(max(V.states - 1u, 1u));
    return vec4f(mix(bg, vec3f(0.95, 0.35, 0.25), 0.25 + 0.75 * f), 1.0);
  }
  if (V.trails == 1u && heat > 0.0) { return vec4f(mix(bg, vec3f(0.42, 0.25, 0.75), heat * 0.4), 1.0); }
  return vec4f(bg, 1.0);
}
`;

export class GpuLife {
  n: number;
  private bufs: [GPUBuffer, GPUBuffer];
  private cur = 0;
  private params: GPUBuffer;
  private brush: GPUBuffer;
  private viewBuf: GPUBuffer;
  private stepPipe: GPUComputePipeline;
  private stepBinds: GPUBindGroup[];
  private paintPipe: GPUComputePipeline;
  private paintBinds: GPUBindGroup[];
  private render: GPURenderPipeline;
  private renderBinds: GPUBindGroup[];
  private ctx: GPUCanvasContext;
  private states = 2;

  constructor(private device: GPUDevice, private canvas: HTMLCanvasElement, n: number) {
    const ctx = canvas.getContext('webgpu');
    if (!ctx) throw new Error('No WebGPU canvas context');
    this.ctx = ctx;
    const format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device, format, alphaMode: 'opaque' });
    this.n = n;
    const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    this.bufs = [device.createBuffer({ size: n * n * 4, usage: S }), device.createBuffer({ size: n * n * 4, usage: S })];
    const U = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    this.params = device.createBuffer({ size: 32, usage: U });
    this.brush = device.createBuffer({ size: 32, usage: U });
    this.viewBuf = device.createBuffer({ size: 32, usage: U });
    this.stepPipe = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: STEP }), entryPoint: 'main' } });
    this.stepBinds = [0, 1].map((c) => device.createBindGroup({
      layout: this.stepPipe.getBindGroupLayout(0),
      entries: [this.params, this.bufs[c], this.bufs[1 - c]].map((buffer, binding) => ({ binding, resource: { buffer } })),
    }));
    this.paintPipe = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: PAINT }), entryPoint: 'main' } });
    this.paintBinds = this.bufs.map((b) => device.createBindGroup({
      layout: this.paintPipe.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.brush } }, { binding: 1, resource: { buffer: b } }],
    }));
    const rmod = device.createShaderModule({ code: RENDER });
    this.render = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: rmod, entryPoint: 'vs' },
      fragment: { module: rmod, entryPoint: 'fs', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });
    this.renderBinds = this.bufs.map((b) => device.createBindGroup({
      layout: this.render.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.viewBuf } }, { binding: 1, resource: { buffer: b } }],
    }));
  }

  setRule(r: LifeRule): void {
    this.states = r.states;
    this.device.queue.writeBuffer(this.params, 0, new Uint32Array([this.n, r.birth, r.survive, r.nbhd === 'vn' ? 1 : 0, r.states, HEAT_DECAY, 0, 0]));
  }

  setState(a: Uint32Array): void {
    for (const b of this.bufs) this.device.queue.writeBuffer(b, 0, a.buffer as ArrayBuffer, a.byteOffset, a.byteLength);
  }

  step(count: number): void {
    const enc = this.device.createCommandEncoder();
    const g = Math.ceil(this.n / 16);
    for (let s = 0; s < count; s++) {
      const pass = enc.beginComputePass();
      pass.setPipeline(this.stepPipe);
      pass.setBindGroup(0, this.stepBinds[this.cur]);
      pass.dispatchWorkgroups(g, g);
      pass.end();
      this.cur = 1 - this.cur;
    }
    this.device.queue.submit([enc.finish()]);
  }

  paint(cx: number, cy: number, r: number, v: number): void {
    const buf = new ArrayBuffer(32);
    new Float32Array(buf, 0, 3).set([cx, cy, r]);
    new Uint32Array(buf, 12, 5).set([v, this.n, 0, 0, 0]);
    this.device.queue.writeBuffer(this.brush, 0, buf);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.paintPipe);
    pass.setBindGroup(0, this.paintBinds[this.cur]);
    const g = Math.ceil(this.n / 16);
    pass.dispatchWorkgroups(g, g);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  draw(view: { mode: 'age' | 'plain'; trails: boolean; ox: number; oy: number; zoom: number }): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr)), h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    const buf = new ArrayBuffer(32);
    new Uint32Array(buf, 0, 4).set([this.n, view.mode === 'plain' ? 1 : 0, view.trails ? 1 : 0, this.states]);
    new Float32Array(buf, 16, 4).set([view.ox, view.oy, view.zoom, 0]);
    this.device.queue.writeBuffer(this.viewBuf, 0, buf);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
    });
    pass.setPipeline(this.render);
    pass.setBindGroup(0, this.renderBinds[this.cur]);
    pass.draw(3);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  async read(): Promise<Uint32Array> {
    return new Uint32Array(await readBuffer(this.device, this.bufs[this.cur], this.n * this.n * 4));
  }

  destroy(): void {
    for (const b of [...this.bufs, this.params, this.brush, this.viewBuf]) b.destroy();
  }
}
