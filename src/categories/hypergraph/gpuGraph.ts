import { readBuffer } from '../../gpu/device';
import type { Edge } from './model';

/**
 * WebGPU force-directed layout and renderer for hypergraphs, in 2D or 3D.
 *
 * Positions live in a GPU storage buffer. Each frame runs several layout
 * iterations as compute passes (all-pairs repulsion through workgroup tiles,
 * spring attraction along a CSR neighbour list) and then draws straight from
 * the same buffer, so nothing is copied back except occasional bounds for
 * auto-fit and a snapshot when the graph changes.
 */

export const LAYOUT_WGSL = /* wgsl */ `
struct Params {
  n: u32, dims: u32, maxStep: f32, repulsion: f32,
  attraction: f32, gravity: f32, pad0: f32, pad1: f32,
};
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> pos: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> disp: array<vec4f>;
@group(0) @binding(3) var<storage, read> offsets: array<u32>;
@group(0) @binding(4) var<storage, read> nbrs: array<u32>;

var<workgroup> tile: array<vec4f, 256>;

@compute @workgroup_size(256)
fn forces(@builtin(global_invocation_id) gid: vec3u, @builtin(local_invocation_index) lid: u32) {
  let i = gid.x;
  let valid = i < P.n;
  var p = vec3f(0.0);
  if (valid) { p = pos[i].xyz; }
  var f = vec3f(0.0);
  let tiles = (P.n + 255u) / 256u;
  for (var t = 0u; t < tiles; t++) {
    let j = t * 256u + lid;
    if (j < P.n) { tile[lid] = vec4f(pos[j].xyz, 1.0); } else { tile[lid] = vec4f(0.0); }
    workgroupBarrier();
    if (valid) {
      for (var k = 0u; k < 256u; k++) {
        let q = tile[k];
        let d = p - q.xyz;
        let d2 = dot(d, d);
        if (q.w > 0.0 && d2 > 1e-9) { f += d * (P.repulsion / d2); }
      }
    }
    workgroupBarrier();
  }
  if (!valid) { return; }
  for (var e = offsets[i]; e < offsets[i + 1u]; e++) {
    let d = pos[nbrs[e]].xyz - p;
    f += d * (length(d) * P.attraction);
  }
  f -= p * P.gravity;
  if (P.dims == 2u) { f.z = 0.0; }
  disp[i] = vec4f(f, 0.0);
}

@compute @workgroup_size(256)
fn apply(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= P.n) { return; }
  var d = disp[i].xyz;
  let len = length(d);
  if (len > P.maxStep) { d *= P.maxStep / len; }
  var p = pos[i].xyz + d;
  if (P.dims == 2u) { p.z = 0.0; }
  pos[i] = vec4f(p, 0.0);
}
`;

export const RENDER_WGSL = /* wgsl */ `
struct Cam {
  view: mat4x4f,       // world -> pixel space (x right, y down, z toward viewer)
  viewport: vec2f,
  radius: f32,
  lineWidth: f32,
  ink: vec4f,
  dot: vec4f,
  arrow: f32,
  depthCue: f32,
  pad0: f32,
  pad1: f32,
};
@group(0) @binding(0) var<uniform> C: Cam;
@group(0) @binding(1) var<storage, read> pos: array<vec4f>;
@group(0) @binding(2) var<storage, read> pairs: array<vec2u>;
@group(0) @binding(3) var<storage, read> tris: array<vec4u>;
@group(0) @binding(4) var<storage, read> rings: array<vec2u>;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) color: vec4f,
  @location(1) local: vec2f,
};

fn toPixel(i: u32) -> vec3f {
  return (C.view * vec4f(pos[i].xyz, 1.0)).xyz;
}
fn toClip(px: vec2f) -> vec4f {
  return vec4f(px.x / C.viewport.x * 2.0 - 1.0, 1.0 - px.y / C.viewport.y * 2.0, 0.0, 1.0);
}
// Fade far-away elements in 3D so depth reads at a glance.
fn cue(z: f32) -> f32 {
  return mix(1.0, clamp(0.55 + z * 0.45, 0.15, 1.0), C.depthCue);
}

const QUAD = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));

@vertex
fn edgeVS(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Out {
  let pr = pairs[ii];
  let a = toPixel(pr.x);
  let b = toPixel(pr.y);
  var dir = b.xy - a.xy;
  let len = max(length(dir), 1e-4);
  dir = dir / len;
  let nrm = vec2f(-dir.y, dir.x);
  let c = QUAD[vi];
  let along = select(a.xy, b.xy, c.x > 0.0);
  let px = along + nrm * c.y * C.lineWidth * 0.5;
  var o: Out;
  o.clip = toClip(px);
  let z = select(a.z, b.z, c.x > 0.0);
  o.color = vec4f(C.ink.rgb, C.ink.a * cue(z));
  o.local = c;
  return o;
}

@vertex
fn arrowVS(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Out {
  let pr = pairs[ii];
  let a = toPixel(pr.x);
  let b = toPixel(pr.y);
  let v = b.xy - a.xy;
  let len = length(v);
  var o: Out;
  o.local = vec2f(0.0);
  if (len < C.arrow * 2.5) { o.clip = vec4f(2.0, 2.0, 0.0, 1.0); o.color = vec4f(0.0); return o; }
  let dir = v / len;
  let nrm = vec2f(-dir.y, dir.x);
  let tip = b.xy - dir * (C.radius + C.lineWidth);
  var px = tip;
  if (vi == 1u) { px = tip - dir * C.arrow + nrm * C.arrow * 0.5; }
  if (vi == 2u) { px = tip - dir * C.arrow - nrm * C.arrow * 0.5; }
  o.clip = toClip(px);
  o.color = vec4f(C.ink.rgb, C.ink.a * cue(b.z));
  return o;
}

@vertex
fn triVS(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Out {
  let t = tris[ii];
  var idx = t.x;
  if (vi == 1u) { idx = t.y; }
  if (vi == 2u) { idx = t.z; }
  let p = toPixel(idx);
  let hues = array<vec3f, 4>(vec3f(0.30, 0.55, 0.95), vec3f(0.95, 0.50, 0.25), vec3f(0.30, 0.80, 0.55), vec3f(0.70, 0.40, 0.90));
  var o: Out;
  o.clip = toClip(p.xy);
  o.color = vec4f(hues[(t.w - 3u) % 4u], 0.13 * cue(p.z));
  o.local = vec2f(0.0);
  return o;
}

@vertex
fn dotVS(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Out {
  let p = toPixel(ii);
  let c = QUAD[vi];
  var o: Out;
  o.clip = toClip(p.xy + c * C.radius);
  o.color = vec4f(C.dot.rgb, C.dot.a * cue(p.z));
  o.local = c;
  return o;
}

@vertex
fn ringVS(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Out {
  let r = rings[ii];
  let p = toPixel(r.x);
  let c = QUAD[vi];
  // kind 0: unary edge (ring around the vertex); kind 1: self-loop (small ring beside it)
  let size = select(C.radius * 2.2, C.radius * 2.0, r.y == 1u);
  let centre = select(p.xy, p.xy + vec2f(C.radius * 2.0, -C.radius * 2.0), r.y == 1u);
  var o: Out;
  o.clip = toClip(centre + c * (size + C.lineWidth));
  o.color = vec4f(C.ink.rgb, C.ink.a * cue(p.z));
  o.local = c * (size + C.lineWidth) / size;
  return o;
}

@fragment
fn flatFS(i: Out) -> @location(0) vec4f { return i.color; }

@fragment
fn dotFS(i: Out) -> @location(0) vec4f {
  if (dot(i.local, i.local) > 1.0) { discard; }
  return i.color;
}

@fragment
fn ringFS(i: Out) -> @location(0) vec4f {
  let d = length(i.local);
  if (abs(d - 1.0) > 0.12) { discard; }
  return i.color;
}
`;

export interface GraphDrawOptions {
  arrows: boolean;
  vertices: boolean;
  dark: boolean;
  background: [number, number, number];
}

export interface Camera {
  dims: 2 | 3;
  yaw: number;
  pitch: number;
  scale: number;
  /** Pan in pixels. */
  panX: number;
  panY: number;
  /** World-space point shown at the centre. */
  centre: [number, number, number];
}

export interface Bounds {
  centre: [number, number, number];
  /** Half-extents in x, y and the bounding radius. */
  halfX: number;
  halfY: number;
  radius: number;
}

export class GpuGraph {
  n = 0;
  dims: 2 | 3 = 2;
  temperature = 1;
  private ids: number[] = [];
  private pos: GPUBuffer | null = null;
  private disp: GPUBuffer | null = null;
  private offsets: GPUBuffer | null = null;
  private nbrs: GPUBuffer | null = null;
  private pairs: GPUBuffer | null = null;
  private tris: GPUBuffer | null = null;
  private rings: GPUBuffer | null = null;
  private pairCount = 0;
  private triCount = 0;
  private ringCount = 0;
  private params: GPUBuffer;
  private cam: GPUBuffer;
  private layoutBind: GPUBindGroup | null = null;
  private renderBind: GPUBindGroup | null = null;
  private forcesPipe: GPUComputePipeline;
  private applyPipe: GPUComputePipeline;
  private layoutLayout: GPUBindGroupLayout;
  private renderLayout: GPUBindGroupLayout;
  private pipes: Record<'edge' | 'arrow' | 'tri' | 'dot' | 'ring', GPURenderPipeline>;
  private ctx: GPUCanvasContext;
  private format: GPUTextureFormat;
  private boundsBusy = false;
  private syncChain: Promise<void> = Promise.resolve();
  bounds: Bounds | null = null;

  constructor(private device: GPUDevice, private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('webgpu')!;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device, format: this.format, alphaMode: 'opaque' });

    this.params = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.cam = device.createBuffer({ size: 144, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

    const S = GPUShaderStage;
    this.layoutLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: S.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: S.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: S.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: S.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: S.COMPUTE, buffer: { type: 'read-only-storage' } },
      ],
    });
    const layoutModule = device.createShaderModule({ code: LAYOUT_WGSL });
    const pl = device.createPipelineLayout({ bindGroupLayouts: [this.layoutLayout] });
    this.forcesPipe = device.createComputePipeline({ layout: pl, compute: { module: layoutModule, entryPoint: 'forces' } });
    this.applyPipe = device.createComputePipeline({ layout: pl, compute: { module: layoutModule, entryPoint: 'apply' } });

    this.renderLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: S.VERTEX, buffer: { type: 'uniform' } },
        ...[1, 2, 3, 4].map((binding) => ({ binding, visibility: S.VERTEX, buffer: { type: 'read-only-storage' as const } })),
      ],
    });
    const rm = device.createShaderModule({ code: RENDER_WGSL });
    const rpl = device.createPipelineLayout({ bindGroupLayouts: [this.renderLayout] });
    const blend: GPUBlendState = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    };
    const mk = (vs: string, fs: string) => device.createRenderPipeline({
      layout: rpl,
      vertex: { module: rm, entryPoint: vs },
      fragment: { module: rm, entryPoint: fs, targets: [{ format: this.format, blend }] },
      primitive: { topology: 'triangle-list' },
    });
    this.pipes = { edge: mk('edgeVS', 'flatFS'), arrow: mk('arrowVS', 'flatFS'), tri: mk('triVS', 'flatFS'), dot: mk('dotVS', 'dotFS'), ring: mk('ringVS', 'ringFS') };
  }

  /** Replaces the graph, keeping positions of vertices that already existed. Calls are serialised. */
  sync(edges: Edge[]): Promise<void> {
    this.syncChain = this.syncChain.then(() => this.doSync(edges));
    return this.syncChain;
  }

  private async doSync(edges: Edge[]): Promise<void> {
    const old = new Map<number, [number, number, number]>();
    if (this.pos && this.n > 0) {
      const data = new Float32Array(await readBuffer(this.device, this.pos, this.n * 16));
      this.ids.forEach((id, i) => old.set(id, [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]));
    }
    const device = this.device;
    const ids: number[] = [];
    const index = new Map<number, number>();
    for (const e of edges) for (const v of e) if (!index.has(v)) { index.set(v, ids.length); ids.push(v); }
    const n = ids.length;

    // Link list (consecutive vertices of each hyperedge), fills and rings.
    const pairs: number[] = [];
    const tris: number[] = [];
    const rings: number[] = [];
    for (const e of edges) {
      if (e.length === 1) rings.push(index.get(e[0])!, 0);
      for (let j = 0; j + 1 < e.length; j++) {
        const a = index.get(e[j])!, b = index.get(e[j + 1])!;
        if (a === b) rings.push(a, 1); else pairs.push(a, b);
      }
      if (e.length >= 3) {
        const a = index.get(e[0])!;
        for (let j = 1; j + 1 < e.length; j++) tris.push(a, index.get(e[j])!, index.get(e[j + 1])!, Math.min(e.length, 6));
      }
    }

    // Positions: keep old ones, put new vertices next to a placed neighbour.
    const pos = new Float32Array(Math.max(1, n) * 4);
    const placed = new Uint8Array(n);
    ids.forEach((id, i) => {
      const p = old.get(id);
      if (p) { pos[i * 4] = p[0]; pos[i * 4 + 1] = p[1]; pos[i * 4 + 2] = this.dims === 3 ? p[2] : 0; placed[i] = 1; }
    });
    const jitter = () => (Math.random() - 0.5);
    for (let sweep = 0; sweep < 12; sweep++) {
      let changed = false;
      for (let k = 0; k < pairs.length; k += 2) {
        for (const [a, b] of [[pairs[k], pairs[k + 1]], [pairs[k + 1], pairs[k]]]) {
          if (!placed[a] && placed[b] === 1) {
            pos[a * 4] = pos[b * 4] + jitter();
            pos[a * 4 + 1] = pos[b * 4 + 1] + jitter();
            pos[a * 4 + 2] = this.dims === 3 ? pos[b * 4 + 2] + jitter() : 0;
            placed[a] = 2;
            changed = true;
          }
        }
      }
      for (let i = 0; i < n; i++) if (placed[i] === 2) placed[i] = 1;
      if (!changed) break;
    }
    const spread = Math.cbrt(n) + 1;
    for (let i = 0; i < n; i++) {
      if (!placed[i]) {
        pos[i * 4] = jitter() * spread;
        pos[i * 4 + 1] = jitter() * spread;
        pos[i * 4 + 2] = this.dims === 3 ? jitter() * spread : 0;
      }
    }

    // CSR adjacency for springs (both directions).
    const deg = new Uint32Array(n + 1);
    for (let k = 0; k < pairs.length; k += 2) { deg[pairs[k]]++; deg[pairs[k + 1]]++; }
    const offsets = new Uint32Array(n + 1);
    for (let i = 0; i < n; i++) offsets[i + 1] = offsets[i] + deg[i];
    const fill = offsets.slice(0, n);
    const nbrs = new Uint32Array(Math.max(1, offsets[n]));
    for (let k = 0; k < pairs.length; k += 2) {
      const a = pairs[k], b = pairs[k + 1];
      nbrs[fill[a]++] = b;
      nbrs[fill[b]++] = a;
    }

    const make = (data: ArrayBufferView, usage = 0) => {
      const buf = device.createBuffer({ size: Math.max(16, Math.ceil(data.byteLength / 16) * 16), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC | usage });
      device.queue.writeBuffer(buf, 0, data.buffer, data.byteOffset, data.byteLength);
      return buf;
    };
    [this.pos, this.disp, this.offsets, this.nbrs, this.pairs, this.tris, this.rings].forEach((b) => b?.destroy());
    this.pos = make(pos);
    this.disp = make(new Float32Array(Math.max(1, n) * 4));
    this.offsets = make(offsets);
    this.nbrs = make(nbrs);
    this.pairs = make(Uint32Array.from(pairs.length ? pairs : [0, 0]));
    this.tris = make(Uint32Array.from(tris.length ? tris : [0, 0, 0, 3]));
    this.rings = make(Uint32Array.from(rings.length ? rings : [0, 0]));
    this.pairCount = pairs.length / 2;
    this.triCount = tris.length / 4;
    this.ringCount = rings.length / 2;
    this.ids = ids;
    this.n = n;
    this.layoutBind = device.createBindGroup({
      layout: this.layoutLayout,
      entries: [this.params, this.pos, this.disp, this.offsets, this.nbrs].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    this.renderBind = device.createBindGroup({
      layout: this.renderLayout,
      entries: [this.cam, this.pos, this.pairs, this.tris, this.rings].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    this.temperature = Math.max(this.temperature, 0.5);
  }

  /** Switches between a flat and a 3D layout; going to 3D lifts vertices off the plane. */
  async setDims(dims: 2 | 3): Promise<void> {
    if (dims === this.dims) return;
    this.dims = dims;
    if (this.pos && this.n > 0) {
      await this.syncChain;
      const data = new Float32Array(await readBuffer(this.device, this.pos, this.n * 16));
      const spread = Math.cbrt(this.n) * 0.5;
      for (let i = 0; i < this.n; i++) data[i * 4 + 2] = dims === 3 ? (Math.random() - 0.5) * spread : 0;
      this.device.queue.writeBuffer(this.pos, 0, data);
    }
    this.temperature = 1;
  }

  /** Runs layout iterations; the step size cools a little each call. */
  tick(iterations: number): void {
    if (!this.layoutBind || this.n === 0 || this.temperature <= 0.02) return;
    const maxStep = this.temperature * Math.max(1, Math.sqrt(this.n) / 3);
    this.device.queue.writeBuffer(this.params, 0, new Uint32Array([this.n, this.dims]));
    this.device.queue.writeBuffer(this.params, 8, new Float32Array([maxStep, 1.0, 0.5, 0.002]));
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setBindGroup(0, this.layoutBind);
    const groups = Math.ceil(this.n / 256);
    for (let k = 0; k < iterations; k++) {
      pass.setPipeline(this.forcesPipe);
      pass.dispatchWorkgroups(groups);
      pass.setPipeline(this.applyPipe);
      pass.dispatchWorkgroups(groups);
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
    this.temperature = Math.max(0.01, this.temperature * Math.pow(this.n > 500 ? 0.993 : 0.985, iterations));
  }

  /** Iterations per frame that keep the all-pairs work near a fixed budget. */
  iterationsPerFrame(): number {
    return Math.max(1, Math.min(24, Math.floor(6e7 / Math.max(1, this.n * this.n))));
  }

  /** Refreshes `bounds` from the GPU without blocking (used for auto-fit). */
  refreshBounds(): void {
    if (this.boundsBusy || !this.pos || this.n === 0) return;
    this.boundsBusy = true;
    const n = this.n;
    readBuffer(this.device, this.pos, n * 16).then((buf) => {
      const d = new Float32Array(buf);
      let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < n; i++) {
        const x = d[i * 4], y = d[i * 4 + 1], z = d[i * 4 + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      const centre: [number, number, number] = [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2];
      let r2 = 0;
      for (let i = 0; i < n; i++) {
        const dx = d[i * 4] - centre[0], dy = d[i * 4 + 1] - centre[1], dz = d[i * 4 + 2] - centre[2];
        r2 = Math.max(r2, dx * dx + dy * dy + dz * dz);
      }
      this.bounds = { centre, halfX: (maxX - minX) / 2, halfY: (maxY - minY) / 2, radius: Math.sqrt(r2) };
    }).catch(() => { /* buffer replaced mid-read; try again next frame */ }).finally(() => { this.boundsBusy = false; });
  }

  /** Copies the current positions back (for thumbnails and bookmarks). */
  async positions(): Promise<{ ids: number[]; xyz: Float32Array }> {
    await this.syncChain;
    if (!this.pos || this.n === 0) return { ids: [], xyz: new Float32Array(0) };
    return { ids: this.ids.slice(), xyz: new Float32Array(await readBuffer(this.device, this.pos, this.n * 16)) };
  }

  draw(cam: Camera, opts: GraphDrawOptions): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }

    const view = viewMatrix(cam, w, h, dpr);
    const radius = Math.max(1.2, Math.min(4, cam.scale * 0.12)) * dpr;
    const lineWidth = Math.max(0.8, Math.min(2.2, cam.scale * 0.05)) * dpr;
    const ink = opts.dark ? [0.86, 0.89, 0.94, 0.7] : [0.12, 0.16, 0.24, 0.72];
    const dotC = opts.dark ? [1.0, 0.71, 0.33, 1] : [0.76, 0.25, 0.05, 1];
    const u = new Float32Array(36);
    u.set(view, 0);
    u.set([w, h, radius, lineWidth], 16);
    u.set(ink, 20);
    u.set(dotC, 24);
    u.set([Math.max(3, Math.min(8, cam.scale * 0.2)) * dpr, cam.dims === 3 ? 1 : 0, 0, 0], 28);
    this.device.queue.writeBuffer(this.cam, 0, u);

    const enc = this.device.createCommandEncoder();
    const [r, g, b] = opts.background;
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r, g, b, a: 1 } }],
    });
    if (this.renderBind && this.n > 0) {
      pass.setBindGroup(0, this.renderBind);
      if (this.triCount) { pass.setPipeline(this.pipes.tri); pass.draw(3, this.triCount); }
      if (this.pairCount) { pass.setPipeline(this.pipes.edge); pass.draw(6, this.pairCount); }
      if (opts.arrows && this.pairCount) { pass.setPipeline(this.pipes.arrow); pass.draw(3, this.pairCount); }
      if (this.ringCount) { pass.setPipeline(this.pipes.ring); pass.draw(6, this.ringCount); }
      if (opts.vertices) { pass.setPipeline(this.pipes.dot); pass.draw(6, this.n); }
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  destroy(): void {
    [this.pos, this.disp, this.offsets, this.nbrs, this.pairs, this.tris, this.rings, this.params, this.cam].forEach((b) => b?.destroy());
    this.layoutBind = null;
    this.renderBind = null;
    this.n = 0;
  }
}

/** World -> device-pixel transform: rotate about the centre (3D), scale, then pan. Column-major. */
export function viewMatrix(cam: Camera, w: number, h: number, dpr: number): Float32Array {
  const s = cam.scale * dpr;
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  // R = Rx(pitch) * Ry(yaw); identity in 2D.
  const R = cam.dims === 3
    ? [cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy]
    : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  // rows of R as stored: R[col*3+row]
  const [c0, c1, c2] = cam.centre;
  const tx = -(R[0] * c0 + R[3] * c1 + R[6] * c2);
  const ty = -(R[1] * c0 + R[4] * c1 + R[7] * c2);
  const tz = -(R[2] * c0 + R[5] * c1 + R[8] * c2);
  const ox = w / 2 + cam.panX * dpr, oy = h / 2 + cam.panY * dpr;
  // Depth is normalised to about [-1, 1] across a fitted scene, for depth cueing only.
  const zs = (2 * s) / Math.max(1, Math.min(w, h));
  return new Float32Array([
    R[0] * s, R[1] * s, R[2] * zs, 0,
    R[3] * s, R[4] * s, R[5] * zs, 0,
    R[6] * s, R[7] * s, R[8] * zs, 0,
    tx * s + ox, ty * s + oy, tz * zs, 1,
  ]);
}
