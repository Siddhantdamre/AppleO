import test from "node:test";
import assert from "node:assert/strict";
import { CL, fit, predict, rng, stats } from "./lib.mjs";
import { classify } from "../docs/field/field.mjs";

function toy(n, seed) {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => { const k = i % 3; return { label: CL[k], x: Array.from({ length: 6 }, (_, j) => (j === k ? 2 : 0) + r() - 0.5) }; });
}

test("logistic regression separates well-separated classes", () => {
  const m = fit(toy(90, 1), { epochs: 200 });
  const te = toy(30, 2);
  const ok = te.filter((r) => { const p = predict(m, r.x); return CL[p.indexOf(Math.max(...p))] === r.label; }).length;
  assert.ok(ok >= 29, `got ${ok}/30`);
});

test("the browser classifier gives the same probabilities as the trainer", () => {
  const rows = toy(90, 3), st = stats(rows), m = fit(rows, { st, epochs: 100 });
  const exported = { mu: Array.from(st.mu), sd: Array.from(st.sd), W: m.W.map((w) => Array.from(w)), classes: CL, centroids: [Array(6).fill(0)], train_dist: [0, 1, 2] };
  for (const r of toy(10, 4)) {
    const a = predict(m, r.x), b = classify(exported, r.x).p;
    a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) < 1e-9));
  }
});

test("familiarity rank grows with distance from the training photos", () => {
  const m = { mu: [0, 0], sd: [1, 1], W: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], classes: CL, centroids: [[0, 0]], train_dist: [0.5, 1, 1.5, 2] };
  assert.equal(classify(m, [0.1, 0]).rank, 0);
  assert.equal(classify(m, [1.2, 0]).rank, 0.5);
  assert.equal(classify(m, [9, 0]).rank, 1);
});

import { downscale } from "../docs/field/prep.mjs";
test("downscale averages blocks and leaves small photos alone", () => {
  const w = 512, h = 256, data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { const x = i % w; data[i * 4] = x % 2 ? 200 : 0; data[i * 4 + 3] = 255; }
  const d = downscale({ data, width: w, height: h });
  assert.equal(d.width, 256); assert.equal(d.height, 128);
  assert.ok(d.data instanceof Uint8Array);
  assert.equal(d.data[0], 100); // a 2x2 block of 0 and 200
  assert.equal(downscale({ data: new Uint8Array(16), width: 2, height: 2 }).width, 2);
});
