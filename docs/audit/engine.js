// Split-leakage audit for image classification datasets. Pure JS, no dependencies:
// runs in the browser (audit/index.html) and in Node (audit/engine.test.mjs).
//
// Question it answers: does the test set contain images the model has effectively
// already seen in training? A random image-level split of a dataset that holds
// flipped / rotated / re-exposed copies of the same leaf puts copies on both sides,
// and test accuracy then measures memorisation, not generalisation.
//
// Method, two stages:
//   1. Candidates: a 64-bit perceptual hash (DCT, "pHash") of all 8 flips and
//      90-degree rotations of each query image, looked up in a multi-index table
//      (8 bands of 8 bits). By the pigeonhole principle any pair within 7 bits
//      shares a band, so this stage never misses a pair within its bit budget.
//   2. Verification: normalised cross-correlation of 32x32 standardised grids under
//      the matching symmetry. Needed because centred leaves on plain backgrounds
//      all hash alike: on the synthetic set, distinct leaves are 2-4 bits apart.

// ---------- random ----------
export function mulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- pixels ----------
// An image is { w, h, data } with data an RGBA byte array (as from canvas ImageData).
export function toGray({ w, h, data }) {
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2];
  return g;
}

// Area-average resize of a grayscale buffer (handles non-integer scale factors).
export function resizeArea(g, w, h, W, H) {
  const out = new Float32Array(W * H), sx = w / W, sy = h / H;
  for (let Y = 0; Y < H; Y++) {
    const y0 = Y * sy, y1 = y0 + sy;
    for (let X = 0; X < W; X++) {
      const x0 = X * sx, x1 = x0 + sx;
      let sum = 0, area = 0;
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
        const wy = Math.min(y + 1, y1) - Math.max(y, y0);
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          const wx = Math.min(x + 1, x1) - Math.max(x, x0), a = wx * wy;
          sum += g[y * w + x] * a; area += a;
        }
      }
      out[Y * W + X] = sum / area;
    }
  }
  return out;
}

// The 8 symmetries of a square n x n grid (identity, rotations, mirrors).
export function dihedral(g, n) {
  const T = [
    (x, y) => [x, y], (x, y) => [n - 1 - y, x], (x, y) => [n - 1 - x, n - 1 - y], (x, y) => [y, n - 1 - x],
    (x, y) => [n - 1 - x, y], (x, y) => [x, n - 1 - y], (x, y) => [y, x], (x, y) => [n - 1 - y, n - 1 - x],
  ];
  return T.map((f) => {
    const o = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const [u, v] = f(x, y); o[v * n + u] = g[y * n + x]; }
    return o;
  });
}

// pHash: 2-D DCT of the 32x32 image, keep the 8x8 lowest frequencies, set a bit
// where a coefficient exceeds their median (DC term excluded from the median).
// More robust to per-pixel noise than a gradient (dHash) on flat backgrounds.
const N = 32; // working resolution
const COS = Array.from({ length: 8 }, (_, k) => Float32Array.from({ length: N }, (_, n) => Math.cos((Math.PI * (n + 0.5) * k) / N)));
export function phash(g) {
  const tmp = new Float32Array(N * 8), v = new Array(64);
  for (let y = 0; y < N; y++) for (let k = 0; k < 8; k++) { let s = 0; for (let x = 0; x < N; x++) s += g[y * N + x] * COS[k][x]; tmp[y * 8 + k] = s; }
  for (let k = 0; k < 8; k++) for (let l = 0; l < 8; l++) { let s = 0; for (let y = 0; y < N; y++) s += tmp[y * 8 + l] * COS[k][y]; v[k * 8 + l] = s; }
  const med = v.slice(1).sort((a, b) => a - b)[31];
  let hi = 0, lo = 0;
  for (let i = 0; i < 64; i++) { const b = i > 0 && v[i] > med ? 1 : 0; if (i < 32) hi = (hi << 1) | b; else lo = (lo << 1) | b; }
  return [hi >>> 0, lo >>> 0];
}

// Zero-mean, unit-variance copy: makes the correlation blind to exposure/contrast.
function standardise(g) {
  let m = 0; for (const x of g) m += x; m /= g.length;
  let v = 0; for (const x of g) v += (x - m) ** 2;
  const sd = Math.sqrt(v / g.length) || 1;
  return g.map((x) => (x - m) / sd);
}

// Per image: 8 hashes (one per symmetry; [0] is the image as stored) and one
// standardised 32x32 grid (4 KB) for the verification step.
export function fingerprint(img) {
  const small = standardise(resizeArea(toGray(img), img.w, img.h, N, N));
  return { h: dihedral(small, N).map(phash), g: small };
}

function popcount(x) { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; }
export const hamming = (a, b) => popcount((a[0] ^ b[0]) >>> 0) + popcount((a[1] ^ b[1]) >>> 0);
const band = (h, k) => ((k < 4 ? h[0] >>> (24 - 8 * k) : h[1] >>> (24 - 8 * (k - 4))) & 0xff);
export function ncc(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s / a.length; }

// Stage 1: candidate pairs whose hashes (under any symmetry of the query) are within
// maxBits. Multi-index hashing with 8 bands of 8 bits, so recall is exact for maxBits <= 7.
export function candidates(ref, query, maxBits = 7) {
  if (maxBits > 7) throw new Error("maxBits > 7 needs more bands; recall would no longer be guaranteed");
  const index = Array.from({ length: 8 }, () => new Map());
  ref.forEach((r, i) => { for (let k = 0; k < 8; k++) { const key = band(r.fp.h[0], k); const m = index[k]; if (!m.has(key)) m.set(key, []); m.get(key).push(i); } });
  return query.map((q) => {
    const found = new Map(); // ref index -> symmetry with the smallest distance
    for (let v = 0; v < 8; v++) {
      const h = q.fp.h[v];
      for (let k = 0; k < 8; k++) for (const i of index[k].get(band(h, k)) ?? []) {
        const d = hamming(h, ref[i].fp.h[0]);
        if (d <= maxBits && (!found.has(i) || d < found.get(i).bits)) found.set(i, { bits: d, symmetry: v });
      }
    }
    return found;
  });
}

// Stage 2: verify each candidate with normalised cross-correlation of the 32x32
// grids under the symmetry the hash picked. Global hashes alone cannot tell "the
// same leaf" from "a similar leaf on the same background"; pixel correlation can.
// Returns one record per query: its best verified similarity (or null) and, if it
// reaches minNcc, the match.
export function crossDuplicates(ref, query, { maxBits = 7, minNcc = 0.985 } = {}) {
  const cand = candidates(ref, query, maxBits);
  return query.map((q, qi) => {
    const variants = dihedral(q.fp.g, N);
    let best = null;
    for (const [i, { bits, symmetry }] of cand[qi]) {
      const s = ncc(variants[symmetry], ref[i].fp.g);
      if (!best || s > best.similarity) best = { query: q, match: ref[i], similarity: s, bits, symmetry };
    }
    return { query: q, best, leaked: !!best && best.similarity >= minNcc };
  });
}

// ---------- full audit ----------
// splits: { train: [{id, cls, fp}], val: [...], test: [...] }
export function audit(splits, { maxBits = 7, minNcc = 0.985 } = {}) {
  const names = Object.keys(splits);
  const classes = Object.fromEntries(names.map((s) => [s, [...new Set(splits[s].map((x) => x.cls))].sort()]));
  const allClasses = [...new Set(names.flatMap((s) => classes[s]))].sort();
  const labelIssues = names.flatMap((s) => {
    const missing = allClasses.filter((c) => !classes[s].includes(c));
    return missing.length ? [`"${s}" has no folder for: ${missing.join(", ")}. Index-based labels would shift for every class after it.`] : [];
  });

  const order = ["train", "val", "test"].filter((s) => names.includes(s)).concat(names.filter((s) => !["train", "val", "test"].includes(s)));
  const pairs = [];
  for (let a = 0; a < order.length; a++) for (let b = a + 1; b < order.length; b++) {
    const ref = splits[order[a]], query = splits[order[b]];
    const results = crossDuplicates(ref, query, { maxBits, minNcc });
    const hits = results.filter((r) => r.leaked).map((r) => r.best);
    const perClass = Object.fromEntries(allClasses.map((c) => [c, { leaked: 0, total: query.filter((q) => q.cls === c).length }]));
    for (const h of hits) perClass[h.query.cls].leaked++;
    pairs.push({
      ref: order[a], query: order[b], queryCount: query.length, leaked: hits.length,
      rate: query.length ? hits.length / query.length : 0,
      labelConflicts: hits.filter((h) => h.query.cls !== h.match.cls).length,
      perClass, hits,
      similarities: results.map((r) => (r.best ? r.best.similarity : null)),
    });
  }
  return { maxBits, minNcc, classes: allClasses, sortedIndex: allClasses.map((c, i) => [i, c]), labelIssues, pairs };
}

// ---------- synthetic leaf dataset (for the demo and the tests) ----------
// Not real data. Four "diseases" differ in spot colour and count; every leaf has
// its own shape, angle, hue and spot layout. Some test/val images are planted
// augmented copies of training images, so the audit's recall can be checked.
export const SYNTH_CLASSES = ["apple_scab", "black_rot", "cedar_apple_rust", "healthy"];
const SPOTS = { apple_scab: [[70, 60, 40], 9], black_rot: [[40, 20, 25], 5], cedar_apple_rust: [[230, 120, 20], 7], healthy: [[0, 0, 0], 0] };

export function makeLeaf(rand, cls, S = 64) {
  const data = new Uint8ClampedArray(S * S * 4);
  const bg = [200 + rand() * 40, 190 + rand() * 40, 170 + rand() * 40];
  const ang = rand() * Math.PI, a = 0.32 + rand() * 0.1, b = 0.16 + rand() * 0.08, cx = 0.5 + (rand() - 0.5) * 0.15, cy = 0.5 + (rand() - 0.5) * 0.15;
  const green = [40 + rand() * 50, 110 + rand() * 70, 30 + rand() * 40];
  const [spotCol, nSpots] = SPOTS[cls];
  const spots = Array.from({ length: nSpots + Math.floor(rand() * 4) * (nSpots ? 1 : 0) }, () => {
    const r = Math.sqrt(rand()) * 0.8, t = rand() * 2 * Math.PI;
    return [r * Math.cos(t), r * Math.sin(t) * 0.8, 0.05 + rand() * 0.07];
  });
  const ca = Math.cos(ang), sa = Math.sin(ang);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const px = x / S - cx, py = y / S - cy;
    const u = (px * ca + py * sa) / a, v = (-px * sa + py * ca) / b;
    let c = bg;
    if (u * u + v * v < 1) {
      c = green.map((g) => g * (0.85 + 0.15 * Math.cos(v * 3)) - (Math.abs(v) < 0.06 ? 25 : 0));
      for (const [su, sv, sr] of spots) if ((u - su) ** 2 + ((v - sv) * (b / a)) ** 2 < (sr / a) ** 2) { c = spotCol; break; }
    }
    const o = 4 * (y * S + x);
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
  }
  return { w: S, h: S, data };
}

export function augment(img, op, rand) {
  const { w, h, data } = img, out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sx = x, sy = y;
    if (op === "flip") sx = w - 1 - x;
    if (op === "rot90") { sx = y; sy = w - 1 - x; }
    const i = 4 * (y * w + x), j = 4 * (sy * w + sx);
    for (let k = 0; k < 3; k++) {
      let val = data[j + k];
      if (op === "brighter") val = val * 1.15 + 12;
      if (op === "noise") val += (rand() - 0.5) * 24;
      out[i + k] = val;
    }
    out[i + 3] = 255;
  }
  return { w, h, data: out };
}

// Returns { splits: {train, val, test} of {id, cls, img}, planted: [{split, id, source, op}] }.
export function makeSyntheticDataset(seed = 1, { perClass = { train: 24, val: 6, test: 6 }, leaks = 7 } = {}) {
  const rand = mulberry32(seed);
  const splits = { train: [], val: [], test: [] };
  for (const s of Object.keys(splits)) for (const cls of SYNTH_CLASSES) for (let i = 0; i < perClass[s]; i++)
    splits[s].push({ id: `${s}/${cls}/leaf_${String(i).padStart(3, "0")}.png`, cls, img: makeLeaf(rand, cls) });
  const ops = ["flip", "rot90", "brighter", "noise"], planted = [];
  for (let k = 0; k < leaks; k++) {
    const src = splits.train[Math.floor(rand() * splits.train.length)], op = ops[k % ops.length];
    const into = k % 3 === 2 ? "val" : "test";
    // One planted copy carries the wrong label: a duplicate filed under another class.
    const cls = k === leaks - 1 ? SYNTH_CLASSES[(SYNTH_CLASSES.indexOf(src.cls) + 1) % 4] : src.cls;
    const id = `${into}/${cls}/aug_${k}_${op}.png`;
    splits[into].push({ id, cls, img: augment(src.img, op, rand) });
    planted.push({ split: into, id, source: src.id, op, wrongLabel: cls !== src.cls });
  }
  return { splits, planted };
}
