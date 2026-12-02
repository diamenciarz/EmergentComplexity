import { readBuffer } from '../../gpu/device';
import { WGSL_HELPERS } from './expr';
import { COLORMAPS, Rule } from './model';

/**
 * Convolution automata on the GPU. The grid lives in two storage buffers that
 * swap roles every step. Each step is one compute dispatch: every invocation
 * sums its neighbourhood with the kernel's non-zero taps, then applies the
 * activation (neural mode) or adds dt·growth (Lenia). The activation formula
 * is compiled into the shader, so changing it rebuilds the pipeline.
 * Drawing reads the buffer directly in a full-screen fragment shader.
 */

const stepShader = (actWgsl: string) => /* wgsl */ `
struct Params { n: u32, ntaps: u32, mode: u32, pad0: u32, dt: f32, mu: f32, sigma: f32, pad1: f32 };
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> src: array<f32>;
@group(0) @binding(2) var<storage, read_write> dst: array<f32>;
@group(0) @binding(3) var<storage, read> taps: array<vec4f>;
${WGSL_HELPERS}
fn act(x: f32) -> f32 { return ${actWgsl}; }

@compute @workgroup_size(16, 16) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.n || id.y >= P.n) { return; }
  let n = i32(P.n);
  let px = i32(id.x);
  let py = i32(id.y);
  var s = 0.0;
  for (var t = 0u; t < P.ntaps; t++) {
    let k = taps[t];
    let x = ((px + i32(k.x)) % n + n) % n;
    let y = ((py + i32(k.y)) % n + n) % n;
    s = s + k.z * src[u32(y * n + x)];
  }
  let i = id.y * P.n + id.x;
  var v: f32;
  if (P.mode == 0u) {
    v = act(s);
  } else {
    let d = (s - P.mu) / P.sigma;
    v = src[i] + P.dt * (2.0 * exp(-0.5 * d * d) - 1.0);
  }
  // NaN fails every comparison, so it becomes 0 here, as on the CPU.
  dst[i] = select(0.0, min(v, 1.0), v >= 0.0);
}
`;

const PAINT = /* wgsl */ `
struct Brush { cx: f32, cy: f32, r: f32, v: f32, n: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(0) @binding(0) var<uniform> B: Brush;
@group(0) @binding(1) var<storage, read_write> cells: array<f32>;
@compute @workgroup_size(16, 16) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= B.n || id.y >= B.n) { return; }
  let n = f32(B.n);
  var d = vec2f(f32(id.x), f32(id.y)) - vec2f(round(B.cx), round(B.cy));
  d = d - n * round(d / n); // shortest way round the torus
  if (dot(d, d) <= B.r * B.r) { cells[id.y * B.n + id.x] = B.v; }
}
`;

const RENDER = /* wgsl */ `
struct View { n: u32, blend: u32, pad0: u32, pad1: u32, stops: array<vec4f, 5> };
@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var<storage, read> cur: array<f32>;
@group(0) @binding(2) var<storage, read> prev: array<f32>;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VO {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VO;
  o.pos = vec4f(p[vi], 0.0, 1.0);
  o.uv = vec2f(p[vi].x * 0.5 + 0.5, 0.5 - p[vi].y * 0.5);
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let c = min(vec2u(i.uv * f32(V.n)), vec2u(V.n - 1u));
  let k = c.y * V.n + c.x;
  var v = cur[k];
  if (V.blend == 1u) { v = 0.5 * (v + prev[k]); }
  let t = clamp(v, 0.0, 1.0) * 4.0;
  let j = min(u32(t), 3u);
  return vec4f(mix(V.stops[j].rgb, V.stops[j + 1u].rgb, t - f32(j)), 1.0);
}
`;

export class GpuConv {
  n: number;
  private bufs: [GPUBuffer, GPUBuffer];
  /** Index of the buffer holding the current state. */
  private cur = 0;
  private taps: GPUBuffer | null = null;
  private ntaps = 0;
  private params: GPUBuffer;
  private brush: GPUBuffer;
  private viewBuf: GPUBuffer;
  private stepLayout: GPUBindGroupLayout;
  private stepPipe: GPUComputePipeline | null = null;
  private stepBinds: GPUBindGroup[] = [];
  private paintPipe: GPUComputePipeline;
  private paintBinds: GPUBindGroup[];
  private render: GPURenderPipeline;
  private renderBinds: GPUBindGroup[];
  private ctx: GPUCanvasContext;
  private actSrc = '';
  private rule: Rule | null = null;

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
    this.viewBuf = device.createBuffer({ size: 16 + 5 * 16, usage: U });

    const C = GPUShaderStage.COMPUTE;
    this.stepLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: C, buffer: { type: 'uniform' } },
        { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: C, buffer: { type: 'storage' } },
        { binding: 3, visibility: C, buffer: { type: 'read-only-storage' } },
      ],
    });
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
    this.renderBinds = [0, 1].map((c) => device.createBindGroup({
      layout: this.render.getBindGroupLayout(0),
      entries: [this.viewBuf, this.bufs[c], this.bufs[1 - c]].map((buffer, binding) => ({ binding, resource: { buffer } })),
    }));
  }

  /** Sets the kernel, the update mode and (if it changed) recompiles the activation. */
  setRule(rule: Rule): void {
    const d = this.device;
    this.rule = rule;
    const { dx, dy, w } = rule.taps;
    const data = new Float32Array(Math.max(1, w.length) * 4);
    for (let i = 0; i < w.length; i++) data.set([dx[i], dy[i], w[i], 0], i * 4);
    if (!this.taps || this.taps.size < data.byteLength) {
      this.taps?.destroy();
      this.taps = d.createBuffer({ size: Math.max(data.byteLength, 4096), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      this.stepBinds = [];
    }
    d.queue.writeBuffer(this.taps, 0, data);
    this.ntaps = w.length;
    const act = rule.mode === 'neural' ? rule.act!.wgsl : 'x';
    if (act !== this.actSrc || !this.stepPipe) {
      this.actSrc = act;
      const layout = d.createPipelineLayout({ bindGroupLayouts: [this.stepLayout] });
      this.stepPipe = d.createComputePipeline({ layout, compute: { module: d.createShaderModule({ code: stepShader(act) }), entryPoint: 'main' } });
    }
    if (!this.stepBinds.length) {
      this.stepBinds = [0, 1].map((c) => d.createBindGroup({
        layout: this.stepLayout,
        entries: [this.params, this.bufs[c], this.bufs[1 - c], this.taps!].map((buffer, binding) => ({ binding, resource: { buffer } })),
      }));
    }
    this.writeParams();
  }

  private writeParams(): void {
    const r = this.rule;
    if (!r) return;
    const buf = new ArrayBuffer(32);
    new Uint32Array(buf, 0, 4).set([this.n, this.ntaps, r.mode === 'neural' ? 0 : 1, 0]);
    new Float32Array(buf, 16, 4).set([r.dt ?? 0, r.mu ?? 0, r.sigma ?? 1, 0]);
    this.device.queue.writeBuffer(this.params, 0, buf);
  }

  setState(a: Float32Array): void {
    for (const b of this.bufs) this.device.queue.writeBuffer(b, 0, a.buffer as ArrayBuffer, a.byteOffset, a.byteLength);
  }

  step(count: number): void {
    if (!this.stepPipe || !this.stepBinds.length) return;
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
    new Float32Array(buf, 0, 4).set([cx, cy, r, v]);
    new Uint32Array(buf, 16, 4).set([this.n, 0, 0, 0]);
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

  draw(colormap: string, blend: boolean): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr)), h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    const buf = new ArrayBuffer(16 + 5 * 16);
    new Uint32Array(buf, 0, 4).set([this.n, blend ? 1 : 0, 0, 0]);
    const stops = (COLORMAPS[colormap] ?? COLORMAPS.ocean).stops;
    const f = new Float32Array(buf, 16, 20);
    stops.forEach((s, i) => f.set([...s, 1], i * 4));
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

  async read(): Promise<Float32Array> {
    return new Float32Array(await readBuffer(this.device, this.bufs[this.cur], this.n * this.n * 4));
  }

  destroy(): void {
    for (const b of [...this.bufs, this.taps, this.params, this.brush, this.viewBuf]) b?.destroy();
  }
}
