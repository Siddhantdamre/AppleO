// Background-shortcut test (after Noyan 2022): classify PlantVillage apple photos from the four
// 16x16 corner patches only (mostly background, no leaf), using colour mean/sd per patch (24 numbers).
import fs from "node:fs";
import path from "node:path";
import jpeg from "jpeg-js";

const root = process.argv[2], outF = process.argv[3];
const classes = { scab: "Apple___Apple_scab", black_rot: "Apple___Black_rot", rust: "Apple___Cedar_apple_rust", healthy: "Apple___healthy" };
let s = 1; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const rows = [];
for (const [label, d] of Object.entries(classes)) for (const f of fs.readdirSync(path.join(root, d)).filter((f) => /\.jpe?g$/i.test(f))) {
  const im = jpeg.decode(fs.readFileSync(path.join(root, d, f)), { useTArray: true });
  const x = [];
  for (const [ox, oy] of [[0, 0], [im.width - 16, 0], [0, im.height - 16], [im.width - 16, im.height - 16]]) for (let c = 0; c < 3; c++) {
    let m = 0, q = 0; for (let y = oy; y < oy + 16; y++) for (let xx = ox; xx < ox + 16; xx++) { const v = im.data[(y * im.width + xx) * 4 + c] / 255; m += v; q += v * v; }
    m /= 256; x.push(m, Math.sqrt(Math.max(0, q / 256 - m * m)));
  }
  rows.push({ label, x });
}
const L = Object.keys(classes);
function run(labels) {
  const data = rows.filter((x) => labels.includes(x.label)).map((x) => ({ ...x, u: r() }));
  const tr = data.filter((x) => x.u < 0.8), te = data.filter((x) => x.u >= 0.8), d = tr[0].x.length, K = labels.length;
  const mu = Array(d).fill(0), sd = Array(d).fill(0);
  tr.forEach((x) => x.x.forEach((v, j) => (mu[j] += v / tr.length))); tr.forEach((x) => x.x.forEach((v, j) => (sd[j] += (v - mu[j]) ** 2 / tr.length)));
  const z = (x) => x.map((v, j) => (v - mu[j]) / (Math.sqrt(sd[j]) + 1e-6));
  const W = Array.from({ length: K }, () => Array(d + 1).fill(0));
  const cnt = labels.map((l) => tr.filter((x) => x.label === l).length), wt = cnt.map((c) => tr.length / (K * c));
  const P = (x) => { const e = W.map((w) => Math.exp(w[d] + w.slice(0, d).reduce((s, v, j) => s + v * x[j], 0))); const t = e.reduce((a, b) => a + b); return e.map((v) => v / t); };
  const Z = tr.map((x) => z(x.x));
  for (let e = 0; e < 500; e++) { const G = W.map(() => Array(d + 1).fill(0));
    tr.forEach((x, i) => { const p = P(Z[i]), y = labels.indexOf(x.label); for (let k = 0; k < K; k++) { const g = wt[y] * (p[k] - (k === y)); for (let j = 0; j < d; j++) G[k][j] += g * Z[i][j]; G[k][d] += g; } });
    for (let k = 0; k < K; k++) for (let j = 0; j <= d; j++) W[k][j] -= 0.5 * G[k][j] / tr.length; }
  let ok = 0; const rec = labels.map(() => [0, 0]);
  te.forEach((x) => { const p = P(z(x.x)), k = p.indexOf(Math.max(...p)), y = labels.indexOf(x.label); rec[y][1]++; if (k === y) { ok++; rec[y][0]++; } });
  const bal = rec.reduce((s, [a, b]) => s + a / b, 0) / K;
  return { classes: labels, n_test: te.length, acc: +(ok / te.length).toFixed(3), balanced_acc: +bal.toFixed(3), chance_balanced: +(1 / K).toFixed(3) };
}
const res = { features: "colour mean and sd of the four 16x16 corner patches (24 numbers), no leaf pixels", four_class: run(L), three_shared: run(["scab", "rust", "healthy"]) };
console.log(JSON.stringify(res, null, 1));
fs.writeFileSync(outF, JSON.stringify(res, null, 1));
