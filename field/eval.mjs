// Lab-to-field evaluation, as fixed in PREREGISTRATION.md. Usage: node eval.mjs pv.json pd.json out.json
import fs from "node:fs";

const [pvF, pdF, outF] = process.argv.slice(2);
const pv = JSON.parse(fs.readFileSync(pvF, "utf8")).rows;
const pd = JSON.parse(fs.readFileSync(pdF, "utf8")).rows.map((r) => ({ ...r, split: r.split || (/\/train-/.test(r.file) ? "train" : "test") }));
import { CL, rng, shuffle, stats, norm, fit, predict, argmax } from "./lib.mjs";

function score(m, rows, st) {
  const conf = CL.map(() => CL.map(() => 0));
  let ok = 0;
  for (const r of rows) { const k = argmax(predict(m, r.x, st)); conf[CL.indexOf(r.label)][k]++; if (CL[k] === r.label) ok++; }
  const recall = CL.map((_, i) => conf[i][i] / Math.max(1, conf[i].reduce((a, b) => a + b)));
  return { n: rows.length, acc: +(ok / rows.length).toFixed(3), balanced: +(recall.reduce((a, b) => a + b) / CL.length).toFixed(3), recall: recall.map((v) => +v.toFixed(3)), confusion: conf };
}
// Wilson 95% interval
const wilson = (p, n) => { const z = 1.96, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d; return [+(c - h).toFixed(3), +(c + h).toFixed(3)]; };

function auroc(pos, neg) { let s = 0; for (const a of pos) for (const b of neg) s += a > b ? 1 : a === b ? 0.5 : 0; return +(s / (pos.length * neg.length)).toFixed(3); }

// ---- splits
const r1 = rng(1);
const pvByC = CL.map((c) => shuffle(pv.filter((r) => r.label === c), r1));
const pvTrain = pvByC.flatMap((a) => a.slice(0, Math.round(a.length * 0.8)));
const pvTest = pvByC.flatMap((a) => a.slice(Math.round(a.length * 0.8)));
const pdTrain = pd.filter((r) => r.split === "train");
const pdTest = pd.filter((r) => r.split === "test");

const res = { classes: CL, sizes: { pvTrain: pvTrain.length, pvTest: pvTest.length, pdTrain: pdTrain.length, pdTest: pdTest.length }, preregistered: {}, exploratory: {} };

const mPV = fit(pvTrain);
const mPD = fit(pdTrain);
const mBoth = fit(pvTrain.concat(pdTrain));
const add = (name, m, rows, st) => { const s = score(m, rows, st); s.acc_ci95 = wilson(s.acc, s.n); res.preregistered[name] = s; console.log(name.padEnd(28), JSON.stringify({ acc: s.acc, ci: s.acc_ci95, bal: s.balanced, recall: s.recall })); };
add("PV -> PV held-out", mPV, pvTest);
add("PV -> PlantDoc test", mPV, pdTest);
add("PlantDoc train -> PlantDoc test", mPD, pdTest);
add("PV + PlantDoc -> PlantDoc test", mBoth, pdTest);

// Out-of-distribution score: distance to the nearest PV training centroid, in PV-standardised space.
const cent = CL.map((c) => { const rows = pvTrain.filter((r) => r.label === c).map((r) => norm(r.x, mPV.st)); return rows[0].map((_, j) => rows.reduce((s, r) => s + r[j], 0) / rows.length); });
const ood = (x) => { const z = norm(x, mPV.st); return Math.min(...cent.map((c) => Math.sqrt(c.reduce((s, v, j) => s + (z[j] - v) ** 2, 0)))); };
res.preregistered.ood_auroc_pvtest_vs_pdtest = auroc(pdTest.map((r) => ood(r.x)), pvTest.map((r) => ood(r.x)));
console.log("OOD AUROC", res.preregistered.ood_auroc_pvtest_vs_pdtest);
const thr = [...pvTrain.map((r) => ood(r.x))].sort((a, b) => a - b)[Math.floor(pvTrain.length * 0.99)];
res.exploratory.ood_threshold_p99_pvtrain = +thr.toFixed(3);
res.exploratory.ood_flag_rate = { pvTest: +(pvTest.filter((r) => ood(r.x) > thr).length / pvTest.length).toFixed(3), pdTest: +(pdTest.filter((r) => ood(r.x) > thr).length / pdTest.length).toFixed(3) };

// Exploratory 0: the PV model never sees PlantDoc, so it can be scored on all PlantDoc apple photos (tighter interval).
{ const s0 = score(mPV, pd); s0.acc_ci95 = wilson(s0.acc, s0.n); res.exploratory.pv_model_on_all_plantdoc = s0; console.log("PV -> all PlantDoc", s0.acc, s0.acc_ci95, s0.balanced); }
// 5-fold CV over all PlantDoc photos, field-only vs lab+field.
{ const r = rng(7), folds = shuffle(pd, r).map((x, i) => ({ ...x, f: i % 5 })); let okP = 0, okB = 0;
  for (let f = 0; f < 5; f++) { const tr = folds.filter((x) => x.f !== f), te = folds.filter((x) => x.f === f);
    const mp = fit(tr), mb = fit(pvTrain.concat(tr));
    for (const x of te) { if (CL[argmax(predict(mp, x.x))] === x.label) okP++; if (CL[argmax(predict(mb, x.x))] === x.label) okB++; } }
  res.exploratory.cv5_all_plantdoc = { n: pd.length, field_only: +(okP / pd.length).toFixed(3), field_only_ci95: wilson(okP / pd.length, pd.length), lab_plus_field: +(okB / pd.length).toFixed(3), lab_plus_field_ci95: wilson(okB / pd.length, pd.length) };
  console.log("CV5", JSON.stringify(res.exploratory.cv5_all_plantdoc)); }

// Exploratory 1: re-standardise with the field photos' own mean/sd (no labels used): a CORAL-style shift.
const s1 = score(mPV, pdTest, stats(pdTrain.concat(pdTest)));
res.exploratory.pv_model_field_restandardised = s1;
{ const s2 = score(mPV, pd, stats(pd)); s2.acc_ci95 = wilson(s2.acc, s2.n); res.exploratory.pv_model_all_plantdoc_restandardised = s2; console.log("PV -> all PD, field re-standardised", s2.acc, s2.acc_ci95, s2.balanced); }
console.log("PV -> PD, field re-standardised", s1.acc, s1.balanced);

// Exploratory 2: learning curve, k field photos per class, with and without PV, 20 draws each.
res.exploratory.learning_curve = [];
for (const k of [1, 2, 5, 10, 20, 40]) {
  const accP = [], accB = [];
  for (let rep = 0; rep < 20; rep++) {
    const r = rng(100 + rep);
    const sub = CL.flatMap((c) => shuffle(pdTrain.filter((x) => x.label === c), r).slice(0, k));
    if (CL.some((c) => !sub.some((x) => x.label === c))) continue;
    accP.push(score(fit(sub, { epochs: 200 }), pdTest).acc);
    accB.push(score(fit(pvTrain.concat(sub), { epochs: 200 }), pdTest).acc);
  }
  const mean = (a) => +(a.reduce((s, v) => s + v, 0) / a.length).toFixed(3);
  const row = { k, field_only: mean(accP), lab_plus_field: mean(accB), draws: accP.length };
  res.exploratory.learning_curve.push(row);
  console.log("k", k, JSON.stringify(row));
}
fs.writeFileSync(outF, JSON.stringify(res, null, 1));
console.log("wrote", outF);
