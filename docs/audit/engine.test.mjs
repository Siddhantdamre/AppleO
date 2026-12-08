import test from "node:test";
import assert from "node:assert/strict";
import * as E from "./engine.js";

const withFp = (items) => items.map((x) => ({ ...x, fp: E.fingerprint(x.img) }));

test("area resize preserves the mean and constant images", () => {
  const rand = E.mulberry32(1), g = Float32Array.from({ length: 37 * 37 }, () => rand() * 255);
  const out = E.resizeArea(g, 37, 37, 9, 8);
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  assert.ok(Math.abs(mean(out) - mean(g)) < 1e-3);
  assert.ok(E.resizeArea(new Float32Array(64).fill(7), 8, 8, 3, 5).every((v) => Math.abs(v - 7) < 1e-9));
});

test("hamming distance matches a bit-by-bit count", () => {
  const rand = E.mulberry32(2);
  for (let t = 0; t < 200; t++) {
    const a = [(rand() * 2 ** 32) >>> 0, (rand() * 2 ** 32) >>> 0], b = [(rand() * 2 ** 32) >>> 0, (rand() * 2 ** 32) >>> 0];
    let n = 0;
    for (let k = 0; k < 32; k++) n += ((a[0] ^ b[0]) >>> k) & 1, n += ((a[1] ^ b[1]) >>> k) & 1;
    assert.equal(E.hamming(a, b), n);
  }
});

test("flipped, rotated, re-exposed and noisy copies are found; the matching symmetry is reported", () => {
  const rand = E.mulberry32(3);
  const src = withFp([{ id: "a", cls: "x", img: E.makeLeaf(rand, "apple_scab") }]);
  for (const op of ["flip", "rot90", "brighter", "noise"]) {
    const q = withFp([{ id: op, cls: "x", img: E.augment(src[0].img, op, rand) }]);
    const [r] = E.crossDuplicates(src, q);
    assert.ok(r.leaked, `${op}: ${JSON.stringify(r.best && { s: r.best.similarity, b: r.best.bits })}`);
    if (op === "flip" || op === "rot90") assert.notEqual(r.best.symmetry, 0, op);
  }
});

test("banded index returns exactly the pairs brute force finds (recall guarantee for <= 7 bits)", () => {
  const rand = E.mulberry32(4);
  const rh = () => [(rand() * 2 ** 32) >>> 0, (rand() * 2 ** 32) >>> 0];
  const flip = (h, n) => { const o = [...h]; const bits = new Set(); while (bits.size < n) bits.add(Math.floor(rand() * 64)); for (const b of bits) { if (b < 32) o[0] = (o[0] ^ (1 << b)) >>> 0; else o[1] = (o[1] ^ (1 << (b - 32))) >>> 0; } return o; };
  const ref = Array.from({ length: 300 }, (_, i) => ({ id: i, fp: { h: [rh()] } }));
  const query = Array.from({ length: 300 }, (_, i) => ({ id: i, fp: { h: Array(8).fill(i < 150 ? flip(ref[i].fp.h[0], i % 9) : rh()) } }));
  const got = E.candidates(ref, query, 7);
  query.forEach((q, qi) => {
    const brute = ref.map((r, i) => [i, E.hamming(q.fp.h[0], r.fp.h[0])]).filter(([, d]) => d <= 7).map(([i]) => i).sort((a, b) => a - b);
    assert.deepEqual([...got[qi].keys()].sort((a, b) => a - b), brute, `query ${qi}`);
  });
});

test("bit budgets above 7 are refused instead of silently losing recall", () => {
  assert.throws(() => E.candidates([], [], 8));
});

test("synthetic dataset: every planted leak is found, and nothing else is flagged", () => {
  const { splits, planted } = E.makeSyntheticDataset(1);
  const fp = Object.fromEntries(Object.entries(splits).map(([s, xs]) => [s, withFp(xs)]));
  const r = E.audit(fp);
  const trainTest = r.pairs.find((p) => p.ref === "train" && p.query === "test");
  const trainVal = r.pairs.find((p) => p.ref === "train" && p.query === "val");
  const flagged = new Set([...trainTest.hits, ...trainVal.hits].map((h) => h.query.id));
  const expected = new Set(planted.map((p) => p.id));
  assert.deepEqual([...flagged].sort(), [...expected].sort());
  for (const h of [...trainTest.hits, ...trainVal.hits]) assert.equal(h.match.id, planted.find((p) => p.id === h.query.id).source);
  assert.equal(trainTest.labelConflicts + trainVal.labelConflicts, planted.filter((p) => p.wrongLabel).length);
});

test("a split missing a class folder is reported as a label-index hazard", () => {
  const rand = E.mulberry32(5);
  const mk = (cls) => ({ id: cls, cls, fp: E.fingerprint(E.makeLeaf(rand, cls)) });
  const r = E.audit({ train: E.SYNTH_CLASSES.map(mk), test: [mk("apple_scab"), mk("healthy")] });
  assert.equal(r.labelIssues.length, 1);
  assert.match(r.labelIssues[0], /black_rot, cedar_apple_rust/);
  assert.deepEqual(r.sortedIndex.map((x) => x[1]), [...E.SYNTH_CLASSES].sort());
});
