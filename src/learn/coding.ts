/**
 * The maths behind the information-theory lessons: the binary symmetric
 * channel, binary entropy, repetition codes and the Hamming(7,4) code.
 * Pure functions, so the numbers the pages show are tested.
 */

/** Binary entropy H(p) in bits: the uncertainty of a coin that lands heads with probability p. */
export function h2(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  return -p * Math.log2(p) - (1 - p) * Math.log2(1 - p);
}

/** Capacity of a binary symmetric channel that flips each bit with probability p, in bits per use. */
export function bscCapacity(p: number): number {
  return 1 - h2(p);
}

/** Shannon–Hartley: capacity in bit/s of a channel `bandwidth` Hz wide at a signal-to-noise power ratio `snr`. */
export function shannonHartley(bandwidth: number, snr: number): number {
  return bandwidth * Math.log2(1 + snr);
}

export const dbToRatio = (db: number) => 10 ** (db / 10);

/** Sends bits through a binary symmetric channel: each one flips with probability p. */
export function bsc(bits: Uint8Array, p: number, random: () => number): Uint8Array {
  return bits.map((b) => (random() < p ? b ^ 1 : b));
}

/** log of n choose k, via a running sum (fine for the n ≤ a few thousand used here). */
export function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  k = Math.min(k, n - k);
  let s = 0;
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
  return s;
}

/** Probability that exactly k of n bits flip on a channel with flip probability p. */
export function binomial(n: number, k: number, p: number): number {
  if (p <= 0) return k === 0 ? 1 : 0;
  if (p >= 1) return k === n ? 1 : 0;
  return Math.exp(logChoose(n, k) + k * Math.log(p) + (n - k) * Math.log(1 - p));
}

/** Bit error rate after majority-vote decoding of an n-fold repetition code (n odd). */
export function repetitionError(n: number, p: number): number {
  let e = 0;
  for (let k = (n + 1) / 2; k <= n; k++) e += binomial(n, k, p);
  return e;
}

/* ------------------------------------------------------------ Hamming(7,4) */

/**
 * Positions 1–7 in the classic layout: parity bits sit at the powers of two
 * (1, 2, 4) and data bits d1–d4 at 3, 5, 6, 7. Parity check i covers every
 * position whose binary number has bit i set, so the failing checks spell out
 * the position of a single error.
 */
export const DATA_POS = [3, 5, 6, 7];
export const PARITY_POS = [1, 2, 4];

/** Encodes 4 data bits into a 7-bit codeword (index 0 = position 1). */
export function hammingEncode(d: ArrayLike<number>): number[] {
  const c = new Array(7).fill(0);
  DATA_POS.forEach((pos, i) => { c[pos - 1] = d[i] & 1; });
  for (const p of PARITY_POS) {
    let x = 0;
    for (let pos = 1; pos <= 7; pos++) if (pos !== p && pos & p) x ^= c[pos - 1];
    c[p - 1] = x;
  }
  return c;
}

/** The syndrome: which parity checks fail, read as a binary number 0–7 (0 = all pass). */
export function syndrome(r: ArrayLike<number>): number {
  let s = 0;
  for (let pos = 1; pos <= 7; pos++) if (r[pos - 1] & 1) s ^= pos;
  return s;
}

/** Decodes a received word: flips the bit the syndrome points at, then reads the data bits. */
export function hammingDecode(r: ArrayLike<number>): { data: number[]; fixed: number; corrected: number[] } {
  const s = syndrome(r);
  const c = Array.from(r, (x) => x & 1);
  if (s) c[s - 1] ^= 1;
  return { data: DATA_POS.map((pos) => c[pos - 1]), fixed: s, corrected: c };
}

let hammingTable: number[] | null = null;
/** For each error pattern weight w (0–7): total data-bit errors over all patterns of that weight, after decoding. */
function hammingWeights(): number[] {
  if (hammingTable) return hammingTable;
  const t = new Array(8).fill(0);
  for (let e = 0; e < 128; e++) {
    const r = Array.from({ length: 7 }, (_, i) => (e >> i) & 1);
    const w = r.reduce((a, b) => a + b, 0);
    // the code is linear, so the all-zero codeword stands for every message
    t[w] += hammingDecode(r).data.reduce((a, b) => a + b, 0);
  }
  return (hammingTable = t);
}

/** Exact data-bit error rate of Hamming(7,4) with syndrome decoding on a BSC with flip probability p. */
export function hammingBitError(p: number): number {
  return hammingWeights().reduce((s, errs, w) => s + errs * p ** w * (1 - p) ** (7 - w), 0) / 4;
}

/** Probability that a 7-bit Hamming block decodes wrongly (two or more flips). */
export function hammingBlockError(p: number): number {
  return 1 - (1 - p) ** 7 - 7 * p * (1 - p) ** 6;
}

/** Hamming distance: the number of positions where two equal-length words differ. */
export function distance(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d;
}

/** Smallest distance between two different codewords. */
export function minDistance(code: string[]): number {
  let d = Infinity;
  for (let i = 0; i < code.length; i++) for (let j = i + 1; j < code.length; j++) d = Math.min(d, distance(code[i], code[j]));
  return d;
}

/* --------------------------------------------------------------- networks */

/** Bytes on an Ethernet wire for one TCP segment carrying `payload` bytes (IPv4, no options). */
export function wireBytes(payload: number): { app: number; tcp: number; ip: number; eth: number; pad: number; phy: number; total: number } {
  const tcp = 20, ip = 20, eth = 18, phy = 20; // Ethernet: 14 header + 4 FCS; on the wire: 8 preamble + 12 inter-frame gap
  const pad = Math.max(0, 46 - (payload + tcp + ip)); // an Ethernet frame carries at least 46 bytes
  return { app: payload, tcp, ip, eth, pad, phy, total: payload + tcp + ip + pad + eth + phy };
}
