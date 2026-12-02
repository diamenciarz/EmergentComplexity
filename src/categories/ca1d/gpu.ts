import { getDevice, readBuffer, storageBuffer } from '../../gpu/device';
import { Boundary, CASpec, evolve, Evolution, ruleTable, tableSize } from './engine';

/**
 * WebGPU evolution of a batch of 1D cellular automata that share k, r,
 * numbering, initial row and boundary. One workgroup owns one rule and walks
 * through every time step, with its 256 threads splitting the row and a
 * barrier between steps, so a whole gallery is a single dispatch.
 */
const SHADER = /* wgsl */ `
struct Params {
  width: u32, steps: u32, k: u32, r: u32,
  totalistic: u32, wrap: u32, tableSize: u32, rules: u32,
};
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> tables: array<u32>;
@group(0) @binding(2) var<storage, read> initRow: array<u32>;
@group(0) @binding(3) var<storage, read_write> cells: array<u32>;   // packed 4 cells per u32
@group(0) @binding(4) var<storage, read_write> bgOut: array<u32>;

const WG: u32 = 256u;

// Rows are padded to a multiple of 4 cells so each u32 word belongs to exactly one row.
fn rowWords() -> u32 { return (P.width + 3u) / 4u; }

fn getCell(rowBase: u32, x: u32) -> u32 {
  return (cells[rowBase + x / 4u] >> ((x % 4u) * 8u)) & 0xffu;
}

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) lid: u32) {
  let rule = wg.x + wg.y * 32768u;
  if (rule >= P.rules) { return; }
  let words = rowWords();
  let base = rule * (P.steps + 1u) * words;
  let tb = rule * P.tableSize;
  let n = 2u * P.r + 1u;

  for (var w = lid; w < words; w += WG) {
    var packed = 0u;
    for (var j = 0u; j < 4u; j++) {
      let x = w * 4u + j;
      if (x < P.width) { packed |= initRow[x] << (j * 8u); }
    }
    cells[base + w] = packed;
  }
  var bg = 0u;
  if (lid == 0u) { bgOut[rule * (P.steps + 1u)] = 0u; }
  storageBarrier();
  workgroupBarrier();

  for (var t = 1u; t <= P.steps; t++) {
    let prev = base + (t - 1u) * words;
    let cur = prev + words;
    for (var w = lid; w < words; w += WG) {
      var packed = 0u;
      for (var j = 0u; j < 4u; j++) {
        let x = w * 4u + j;
        if (x >= P.width) { break; }
        var idx = 0u;
        for (var d = 0u; d < n; d++) {
          let xx = i32(x) + i32(d) - i32(P.r);
          var v: u32;
          if (xx < 0 || xx >= i32(P.width)) {
            if (P.wrap == 1u) {
              v = getCell(prev, u32((xx + i32(P.width)) % i32(P.width)));
            } else {
              v = bg;
            }
          } else {
            v = getCell(prev, u32(xx));
          }
          if (P.totalistic == 1u) { idx += v; } else { idx = idx * P.k + v; }
        }
        packed |= tables[tb + idx] << (j * 8u);
      }
      cells[cur + w] = packed;
    }
    // The infinite background evolves like a uniform row; every thread tracks it.
    var bi = 0u;
    for (var d = 0u; d < n; d++) {
      if (P.totalistic == 1u) { bi += bg; } else { bi = bi * P.k + bg; }
    }
    bg = tables[tb + bi];
    if (lid == 0u) { bgOut[rule * (P.steps + 1u) + t] = bg; }
    storageBarrier();
    workgroupBarrier();
  }
}
`;

const pipelines = new WeakMap<GPUDevice, GPUComputePipeline>();

function pipeline(device: GPUDevice): GPUComputePipeline {
  let p = pipelines.get(device);
  if (!p) {
    p = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: SHADER }), entryPoint: 'main' } });
    pipelines.set(device, p);
  }
  return p;
}

export interface BatchResult {
  evolutions: Evolution[];
  backend: 'gpu' | 'cpu';
  ms: number;
}

/** Evolves every code in `codes` from the same initial row, on the GPU when possible. */
export async function evolveBatch(base: Omit<CASpec, 'code'>, codes: number[], init: Uint8Array, steps: number, boundary: Boundary): Promise<BatchResult> {
  const t0 = performance.now();
  const device = await getDevice();
  const width = init.length;
  const words = Math.ceil(width / 4);
  const cellBytes = codes.length * (steps + 1) * words * 4;
  if (device && codes.length > 0 && cellBytes <= device.limits.maxStorageBufferBindingSize) {
    try {
      const evolutions = await runGpu(device, base, codes, init, steps, boundary);
      return { evolutions, backend: 'gpu', ms: performance.now() - t0 };
    } catch (e) {
      console.warn('GPU evolution failed, using CPU', e);
    }
  }
  const evolutions = codes.map((code) => evolve({ ...base, code }, init, steps, boundary));
  return { evolutions, backend: 'cpu', ms: performance.now() - t0 };
}

async function runGpu(device: GPUDevice, base: Omit<CASpec, 'code'>, codes: number[], init: Uint8Array, steps: number, boundary: Boundary): Promise<Evolution[]> {
  const width = init.length;
  const words = Math.ceil(width / 4);
  const ts = tableSize(base.k, base.r, base.totalistic);
  const tables = new Uint32Array(codes.length * ts);
  codes.forEach((code, i) => tables.set(ruleTable({ ...base, code }), i * ts));
  const params = new Uint32Array([width, steps, base.k, base.r, base.totalistic ? 1 : 0, boundary === 'wrap' ? 1 : 0, ts, codes.length]);

  const uniform = device.createBuffer({ size: params.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(uniform, 0, params);
  const tableBuf = storageBuffer(device, tables);
  const initBuf = storageBuffer(device, Uint32Array.from(init));
  const cellBytes = codes.length * (steps + 1) * words * 4;
  const cellBuf = storageBuffer(device, cellBytes);
  const bgBytes = codes.length * (steps + 1) * 4;
  const bgBuf = storageBuffer(device, bgBytes);

  const pipe = pipeline(device);
  const bind = device.createBindGroup({
    layout: pipe.getBindGroupLayout(0),
    entries: [uniform, tableBuf, initBuf, cellBuf, bgBuf].map((buffer, binding) => ({ binding, resource: { buffer } })),
  });
  const enc = device.createCommandEncoder();
  const pass = enc.beginComputePass();
  pass.setPipeline(pipe);
  pass.setBindGroup(0, bind);
  pass.dispatchWorkgroups(Math.min(codes.length, 32768), Math.ceil(codes.length / 32768));
  pass.end();
  device.queue.submit([enc.finish()]);

  const [cellData, bgData] = await Promise.all([readBuffer(device, cellBuf, cellBytes), readBuffer(device, bgBuf, bgBytes)]);
  [uniform, tableBuf, initBuf, cellBuf, bgBuf].forEach((b) => b.destroy());

  const packed = new Uint8Array(cellData);
  const bg = new Uint32Array(bgData);
  const rowBytes = words * 4;
  return codes.map((_, i) => {
    const cells = new Uint8Array(width * (steps + 1));
    const off = i * (steps + 1) * rowBytes;
    for (let t = 0; t <= steps; t++) cells.set(packed.subarray(off + t * rowBytes, off + t * rowBytes + width), t * width);
    return { width, steps, cells, background: Uint8Array.from(bg.subarray(i * (steps + 1), (i + 1) * (steps + 1))) };
  });
}
