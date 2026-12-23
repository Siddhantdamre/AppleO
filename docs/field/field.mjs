import { downscale } from "./prep.mjs";
// Field-readiness checker: MobileNet v2 features -> exported logistic regression + familiarity score.
const $ = (id) => document.getElementById(id);
const NAMES = { scab: "Apple scab", rust: "Cedar apple rust", healthy: "Healthy" };
const pct = (v) => `${Math.round(v * 100)}%`;

export function standardise(x, mu, sd) { return x.map((v, j) => (v - mu[j]) / sd[j]); }
export function classify(m, x) {
  const z = standardise(x, m.mu, m.sd);
  const s = m.W.map((w) => w.reduce((a, v, j) => (j < z.length ? a + v * z[j] : a + v), 0));
  const mx = Math.max(...s), e = s.map((v) => Math.exp(v - mx)), t = e.reduce((a, b) => a + b);
  const d = Math.min(...m.centroids.map((c) => Math.sqrt(c.reduce((a, v, j) => a + (z[j] - v) ** 2, 0))));
  const rank = m.train_dist.filter((v) => v <= d).length / m.train_dist.length;
  return { p: e.map((v) => v / t), dist: d, rank };
}

async function main() {
  const [m, res] = await Promise.all([fetch("./model.json").then((r) => r.json()), fetch("./results.json").then((r) => r.json())]);
  renderResults(res);
  const net = await mobilenet.load({ version: 2, alpha: 1.0 });
  $("status").textContent = "Ready. Nothing is uploaded.";
  const run = async (img) => {
    const cv = document.createElement("canvas"); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const cx = cv.getContext("2d"); cx.drawImage(img, 0, 0);
    const px = downscale(cx.getImageData(0, 0, cv.width, cv.height));
    const v = tf.tidy(() => net.infer(tf.browser.fromPixels(px), true).squeeze());
    const x = Array.from(await v.data()); v.dispose();
    show(classify(m, x), m);
  };
  $("file").addEventListener("change", (e) => {
    const f = e.target.files[0]; if (!f) return;
    const img = new Image(); img.onload = () => run(img); img.src = URL.createObjectURL(f);
    $("drop").innerHTML = ""; $("drop").appendChild(img);
  });
  const drop = $("drop");
  drop.addEventListener("dragover", (e) => e.preventDefault());
  drop.addEventListener("drop", (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) { const dt = new DataTransfer(); dt.items.add(f); $("file").files = dt.files; $("file").dispatchEvent(new Event("change")); } });
}

function show(r, m) {
  const fam = r.rank <= 0.9 ? ["ok", "Looks like the training photos"] : r.rank <= 0.99 ? ["mid", "Less typical than most training photos"] : ["no", "Unlike the training photos: treat the guess below as unreliable"];
  const order = r.p.map((p, k) => [p, m.classes[k]]).sort((a, b) => b[0] - a[0]);
  $("out").className = "";
  $("out").innerHTML = `<p><span class="tag ${fam[0]}">${fam[1]}</span></p>
    <p class="muted">Farther from the training photos than ${pct(Math.min(r.rank, 1))} of them (${m.train_label}).</p>
    <h2 style="margin-top:14px">Best guess${fam[0] === "no" ? " (low trust)" : ""}</h2>
    ${order.map(([p, c]) => `<div>${NAMES[c]} <span class="muted">${pct(p)}</span></div><div class="bar"><i style="width:${(p * 100).toFixed(1)}%;${fam[0] === "no" ? "background:#8c959f" : ""}"></i></div>`).join("")}
    <p class="muted">Three classes only. Black rot, fire blight, powdery mildew, insect damage and anything else will still be forced into one of these three, which is why the familiarity check comes first.</p>`;
}

function renderResults(res) {
  const p = res.preregistered, e = res.exploratory, pre = res.predictions;
  const row = (name, s, pred) => `<tr><td>${name}</td><td class="num">${s.n}</td><td class="num">${pct(s.acc)}</td><td class="num muted">${pct(s.acc_ci95[0])}–${pct(s.acc_ci95[1])}</td><td class="num">${pct(s.balanced)}</td><td>${pred}</td><td>${s.acc >= pre[name][0] && s.acc <= pre[name][1] ? "inside" : s.acc > pre[name][1] ? "better than predicted" : "worse than predicted"}</td></tr>`;
  const lc = e.learning_curve;
  $("results").className = "";
  $("results").innerHTML = `
  <table><thead><tr><th>Trained on → tested on</th><th class="num">Photos</th><th class="num">Accuracy</th><th class="num">95% interval</th><th class="num">Balanced</th><th>Predicted beforehand</th><th>Result</th></tr></thead><tbody>
  ${row("PV -> PV held-out", p["PV -> PV held-out"], "97% or more")}
  ${row("PV -> PlantDoc test", p["PV -> PlantDoc test"], "40% to 60%")}
  ${row("PlantDoc train -> PlantDoc test", p["PlantDoc train -> PlantDoc test"], "65% to 80%")}
  ${row("PV + PlantDoc -> PlantDoc test", p["PV + PlantDoc -> PlantDoc test"], "PlantDoc-only +0 to +5 points")}
  </tbody></table>
  <p class="muted">PV = PlantVillage (lab photos). PlantDoc = photos from the web of leaves in real settings. Balanced = mean of per-class recall, so a model that always says "healthy" cannot look good.</p>
  <h2 style="margin-top:18px">Background alone gives most of the lab score</h2>
  <p>Using only the four 16×16 corner patches of each PlantVillage photo (24 colour numbers, almost no leaf), a simple classifier gets <b>${pct(res.shortcut.three_shared.balanced_acc)}</b> balanced accuracy on these three classes (chance ${pct(res.shortcut.three_shared.chance_balanced)}), and ${pct(res.shortcut.four_class.balanced_acc)} on all four apple classes. A high lab score does not show that a model has learned the disease.</p>
  <h2 style="margin-top:18px">Larger samples</h2>
  <p>The lab model never sees PlantDoc, so it can be scored on all ${e.pv_model_on_all_plantdoc.n} PlantDoc apple photos: <b>${pct(e.pv_model_on_all_plantdoc.acc)}</b> (${pct(e.pv_model_on_all_plantdoc.acc_ci95[0])}–${pct(e.pv_model_on_all_plantdoc.acc_ci95[1])}), balanced ${pct(e.pv_model_on_all_plantdoc.balanced)}. Five-fold cross-validation over all PlantDoc apple photos: field photos only ${pct(e.cv5_all_plantdoc.field_only)}, lab plus field ${pct(e.cv5_all_plantdoc.lab_plus_field)}.</p>
  <p><b>A fix that needs no field labels.</b> Standardising the features with the mean and spread of unlabelled field photos, instead of the lab photos, lifts the lab model on all PlantDoc apple photos from ${pct(e.pv_model_on_all_plantdoc.acc)} to <b>${pct(e.pv_model_all_plantdoc_restandardised.acc)}</b> (${pct(e.pv_model_all_plantdoc_restandardised.acc_ci95[0])}–${pct(e.pv_model_all_plantdoc_restandardised.acc_ci95[1])}). This uses the photos being classified, but none of their labels: an orchard that has a batch of unlabelled photos can do it.</p>
  <p>The familiarity score separates PlantVillage test photos from PlantDoc photos with AUROC <b>${p.ood_auroc_pvtest_vs_pdtest}</b>. At the 99th-percentile cut-off it flags ${pct(e.ood_flag_rate.pdTest)} of PlantDoc test photos and ${pct(e.ood_flag_rate.pvTest)} of PlantVillage test photos.</p>
  <h2 style="margin-top:18px">How many field photos are needed?</h2>
  <table><thead><tr><th class="num">Field photos per class</th><th class="num">Field only</th><th class="num">Lab + field</th></tr></thead><tbody>
  ${lc.map((r) => `<tr><td class="num">${r.k}</td><td class="num">${pct(r.field_only)}</td><td class="num">${pct(r.lab_plus_field)}</td></tr>`).join("")}
  </tbody></table>
  <p class="muted">Accuracy on the PlantDoc test split, mean of 20 random draws per row. These rows and the "Larger samples" numbers were not pre-registered.</p>`;
}

if (typeof window !== "undefined") main().catch((err) => { $("status").textContent = "Could not load: " + err.message; });
