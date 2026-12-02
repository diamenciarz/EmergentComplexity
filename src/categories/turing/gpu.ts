import { getDevice, readBuffer } from '../../gpu/device';
import { classifyWidths, Motion } from '../machines/history';

/**
 * Runs every machine of an s,k space at once on the GPU, one invocation per
 * rule number, each with its own tape packed 16 cells to a word in private
 * memory. Returns the visited width at steps/2 and steps for the behaviour
 * guess. About 3 million 2,3 machines × 300 steps take a fraction of a second
 * on a desktop GPU, against several seconds on the CPU.
 */
const shader = (words: number) => /* wgsl */ `
struct P { s: u32, k: u32, steps: u32, count: u32, base: u32, offset: u32, _a: u32, _b: u32 };
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read_write> out: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(num_workgroups) nwg: vec3<u32>) {
  let idx = gid.x + gid.y * nwg.x * 64u;
  if (idx >= p.count) { return; }
  let n = p.offset + idx;
  let m = p.s * p.k;
  // decode digits: case i (0 = state 1 colour k-1) is digit m-1-i from the least significant end
  var nxt: array<u32, 9>; var wr: array<u32, 9>; var mv: array<i32, 9>;
  var x = n;
  for (var j = 0u; j < m; j++) {
    let d = x % p.base; x = x / p.base;
    let i = m - 1u - j;               // case index in numbering order
    let st = i / p.k; let rd = p.k - 1u - (i % p.k);
    let slot = st * p.k + rd;
    nxt[slot] = d / (2u * p.k); wr[slot] = (d / 2u) % p.k; mv[slot] = select(-1, 1, (d & 1u) == 1u);
  }
  var tape: array<u32, ${words}>;
  for (var w = 0u; w < ${words}u; w++) { tape[w] = 0u; }
  var pos: i32 = i32(p.steps) + 1;
  var st = 0u; var lo = pos; var hi = pos; var half = 1u;
  let mid = p.steps / 2u;
  for (var t = 0u; t < p.steps; t++) {
    if (t == mid) { half = u32(hi - lo + 1); }
    let up = u32(pos);
    let w = up >> 4u; let sh = (up & 15u) * 2u;
    let c = (tape[w] >> sh) & 3u;
    let slot = st * p.k + c;
    tape[w] = (tape[w] & ~(3u << sh)) | (wr[slot] << sh);
    pos = pos + mv[slot];
    st = nxt[slot];
    lo = min(lo, pos); hi = max(hi, pos);
  }
  out[idx] = (half << 16u) | u32(hi - lo + 1);
}`;

export async function scanTMOnGpu(s: number, k: number, steps: number, out: Uint8Array, order: Motion[]): Promise<boolean> {
  const device = await getDevice();
  if (!device || s * k > 9) return false;
  try {
    const total = out.length;
    const words = Math.ceil((2 * steps + 4) / 16);
    const module = device.createShaderModule({ code: shader(words) });
    const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'main' } });
    const chunk = Math.min(total, 1 << 20);
    const outBuf = device.createBuffer({ size: chunk * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const uni = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const bind = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uni } }, { binding: 1, resource: { buffer: outBuf } }] });
    for (let offset = 0; offset < total; offset += chunk) {
      const count = Math.min(chunk, total - offset);
      device.queue.writeBuffer(uni, 0, new Uint32Array([s, k, steps, count, 2 * s * k, offset, 0, 0]));
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bind);
      const groups = Math.ceil(count / 64);
      const gx = Math.min(groups, 65535);
      pass.dispatchWorkgroups(gx, Math.ceil(groups / gx));
      pass.end();
      device.queue.submit([enc.finish()]);
      const res = new Uint32Array(await readBuffer(device, outBuf, count * 4));
      for (let i = 0; i < count; i++) out[offset + i] = order.indexOf(classifyWidths(res[i] >>> 16, res[i] & 0xffff));
    }
    outBuf.destroy(); uni.destroy();
    return true;
  } catch (e) {
    console.warn('GPU scan failed, using the CPU', e);
    return false;
  }
}
