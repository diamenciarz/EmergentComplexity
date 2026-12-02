/**
 * Shared WebGPU device. Everything GPU-accelerated goes through `getDevice()`,
 * which resolves to null when WebGPU is unavailable or switched off, so each
 * caller can fall back to its CPU path.
 */
const PREF_KEY = 'emergent.useGpu';
let devicePromise: Promise<GPUDevice | null> | null = null;
let adapterInfo = '';
let lastError = '';

export function gpuPreferred(): boolean {
  try { return localStorage.getItem(PREF_KEY) !== '0'; } catch { return true; }
}

export function setGpuPreferred(on: boolean): void {
  try { localStorage.setItem(PREF_KEY, on ? '1' : '0'); } catch { /* ignore */ }
  window.dispatchEvent(new Event('gpuchange'));
}

export function gpuSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

async function init(): Promise<GPUDevice | null> {
  if (!gpuSupported()) { lastError = 'This browser has no WebGPU'; return null; }
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) { lastError = 'No WebGPU adapter available'; return null; }
    const info = (adapter as GPUAdapter & { info?: GPUAdapterInfo }).info;
    adapterInfo = info ? [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') : '';
    // Timestamp queries power the per-stage timings in debug overlays; ask for them where they exist.
    const requiredFeatures: GPUFeatureName[] = adapter.features.has('timestamp-query') ? ['timestamp-query'] : [];
    const device = await adapter.requestDevice({
      requiredFeatures,
      requiredLimits: {
        maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
        maxBufferSize: adapter.limits.maxBufferSize,
      },
    });
    device.lost.then((e) => {
      console.warn('WebGPU device lost:', e.message);
      lastError = `Device lost: ${e.message}`;
      devicePromise = null;
    });
    return device;
  } catch (e) {
    lastError = (e as Error).message;
    return null;
  }
}

/** The shared device, or null if WebGPU is unavailable or disabled by the user. */
export function getDevice(): Promise<GPUDevice | null> {
  if (!gpuPreferred()) return Promise.resolve(null);
  if (!devicePromise) devicePromise = init();
  return devicePromise;
}

export function gpuStatus(): { info: string; error: string } {
  return { info: adapterInfo, error: lastError };
}

/** Copies a GPU buffer back to the CPU. */
export async function readBuffer(device: GPUDevice, src: GPUBuffer, size: number): Promise<ArrayBuffer> {
  const staging = device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const enc = device.createCommandEncoder();
  enc.copyBufferToBuffer(src, 0, staging, 0, size);
  device.queue.submit([enc.finish()]);
  await staging.mapAsync(GPUMapMode.READ);
  const out = staging.getMappedRange().slice(0);
  staging.unmap();
  staging.destroy();
  return out;
}

export function storageBuffer(device: GPUDevice, data: ArrayBufferView | number, extraUsage = 0): GPUBuffer {
  const size = typeof data === 'number' ? data : data.byteLength;
  const buf = device.createBuffer({
    size: Math.max(16, Math.ceil(size / 4) * 4),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC | extraUsage,
    mappedAtCreation: typeof data !== 'number',
  });
  if (typeof data !== 'number') {
    new Uint8Array(buf.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    buf.unmap();
  }
  return buf;
}
