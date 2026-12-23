// Export the browser model (lab + field photos, all of them) and the results page data.
import fs from "node:fs";
import { CL, stats, norm, fit, predict, argmax, rng, shuffle } from "./lib.mjs";

const [pvF, pdF, evalF, shortcutF, outDir] = process.argv.slice(2);
const pv = JSON.parse(fs.readFileSync(pvF, "utf8")).rows, pd = JSON.parse(fs.readFileSync(pdF, "utf8")).rows;
const all = pv.concat(pd);
const st = stats(all);
// Pick the L2 strength by 5-fold CV over the field photos (lab photos always in training). Smaller
// weights also make the browser and Node agree: an over-fitted model flips on tiny feature changes.
const folds = shuffle(pd, rng(11)).map((x, i) => ({ ...x, f: i % 5 }));
const cv = [];
for (const l2 of [1e-3, 1e-2, 1e-1, 1]) {
  let ok = 0;
  for (let f = 0; f < 5; f++) { const mm = fit(pv.concat(folds.filter((x) => x.f !== f)), { st, l2, epochs: 200 });
    for (const x of folds.filter((x) => x.f === f)) if (CL[argmax(predict(mm, x.x))] === x.label) ok++; }
  cv.push({ l2, field_cv_acc: +(ok / pd.length).toFixed(3) }); console.log("l2", l2, ok / pd.length);
}
const best = cv.reduce((a, b) => (b.field_cv_acc > a.field_cv_acc + 0.005 || (Math.abs(b.field_cv_acc - a.field_cv_acc) <= 0.005 && b.l2 > a.l2) ? b : a));
const m = fit(all, { st, l2: best.l2 });
const Z = all.map((r) => norm(r.x, st));
const centroids = CL.map((c) => { const z = Z.filter((_, i) => all[i].label === c); return z[0].map((_, j) => z.reduce((s, r) => s + r[j], 0) / z.length); });
const dist = Z.map((z) => Math.min(...centroids.map((c) => Math.sqrt(c.reduce((s, v, j) => s + (z[j] - v) ** 2, 0))))).sort((a, b) => a - b);
const train_dist = Array.from({ length: 200 }, (_, i) => +dist[Math.floor((i / 199) * (dist.length - 1))].toFixed(3));
const r4 = (a) => Array.from(a, (v) => +v.toFixed(4));
const model = { classes: CL, l2: best.l2, l2_cv: cv, features: "mobilenet_v2_1.0_224 penultimate (1280)", train_label: `${pv.length} PlantVillage + ${pd.length} PlantDoc photos`,
  mu: r4(st.mu), sd: r4(st.sd), W: m.W.map(r4), centroids: centroids.map(r4), train_dist };
fs.writeFileSync(`${outDir}/model.json`, JSON.stringify(model));
const ev = JSON.parse(fs.readFileSync(evalF, "utf8"));
ev.shortcut = JSON.parse(fs.readFileSync(shortcutF, "utf8"));
ev.predictions = { "PV -> PV held-out": [0.97, 1], "PV -> PlantDoc test": [0.4, 0.6], "PlantDoc train -> PlantDoc test": [0.65, 0.8],
  "PV + PlantDoc -> PlantDoc test": [ev.preregistered["PlantDoc train -> PlantDoc test"].acc, ev.preregistered["PlantDoc train -> PlantDoc test"].acc + 0.05] };
fs.writeFileSync(`${outDir}/results.json`, JSON.stringify(ev, null, 1));
console.log("model.json", (fs.statSync(`${outDir}/model.json`).size / 1024).toFixed(0), "KB");
