/**
 * Radix-2 FFT, used by the CPU fallback for big kernels (Lenia): convolving
 * an N×N grid with a kernel of radius R costs N²·R² directly but only
 * about N²·log N through the Fourier transform.
 */

function fft1(re: Float64Array, im: Float64Array, off: number, stride: number, n: number, inv: boolean, bitrev: Uint32Array, cos: Float64Array, sin: Float64Array): void {
  for (let i = 0; i < n; i++) {
    const j = bitrev[i];
    if (j > i) {
      const a = off + i * stride, b = off + j * stride;
      let t = re[a]; re[a] = re[b]; re[b] = t;
      t = im[a]; im[a] = im[b]; im[b] = t;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let s = 0; s < n; s += size) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step], wi = inv ? sin[k * step] : -sin[k * step];
        const a = off + (s + k) * stride, b = off + (s + k + half) * stride;
        const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
}

export class FFT2 {
  private bitrev: Uint32Array;
  private cos: Float64Array;
  private sin: Float64Array;
  constructor(public n: number) {
    if (n & (n - 1)) throw new Error('FFT size must be a power of two');
    const bits = Math.log2(n);
    this.bitrev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.bitrev[i] = r;
    }
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let k = 0; k < n / 2; k++) { this.cos[k] = Math.cos((2 * Math.PI * k) / n); this.sin[k] = Math.sin((2 * Math.PI * k) / n); }
  }
  /** In-place 2D transform of an n×n row-major complex array. The inverse is scaled by 1/n². */
  transform(re: Float64Array, im: Float64Array, inv = false): void {
    const n = this.n;
    for (let y = 0; y < n; y++) fft1(re, im, y * n, 1, n, inv, this.bitrev, this.cos, this.sin);
    for (let x = 0; x < n; x++) fft1(re, im, x, n, n, inv, this.bitrev, this.cos, this.sin);
    if (inv) { const s = 1 / (n * n); for (let i = 0; i < re.length; i++) { re[i] *= s; im[i] *= s; } }
  }
}

export const isPow2 = (n: number) => n > 0 && (n & (n - 1)) === 0;
