// Embed leaf photos with a frozen ImageNet MobileNet v2 (1280-d). Usage:
//   node features.mjs <out.json> <label>=<dir> [<label>=<dir> ...] [--max N] [--seed S]
import fs from "node:fs";
import path from "node:path";
import jpeg from "jpeg-js";
import * as tf from "@tensorflow/tfjs";
import "@tensorflow/tfjs-backend-wasm";
import * as mobilenet from "@tensorflow-models/mobilenet";
import { downscale } from "../docs/field/prep.mjs";

const args = process.argv.slice(2);
const out = args[0];
const max = args.includes("--max") ? +args[args.indexOf("--max") + 1] : Infinity;
const seed = args.includes("--seed") ? +args[args.indexOf("--seed") + 1] : 1;
const sets = args.slice(1).filter((a) => a.includes("="));

let s = seed >>> 0;
const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

await tf.setBackend("wasm").catch(() => tf.setBackend("cpu"));
await tf.ready();
const model = await mobilenet.load({ version: 2, alpha: 1.0 });
console.log("backend", tf.getBackend());

const rows = [];
let skipped = 0;
const t0 = Date.now();
for (const spec of sets) {
  const [label, dir] = spec.split("=");
  const files = shuffle(fs.readdirSync(dir).filter((f) => /\.(jpe?g)$/i.test(f)).sort()).slice(0, max);
  for (const f of files) {
    try {
      const img = downscale(jpeg.decode(fs.readFileSync(path.join(dir, f)), { useTArray: true, maxMemoryUsageInMB: 1024 }));
      const v = tf.tidy(() => {
        const x = tf.browser.fromPixels(img);
        return model.infer(x, true).squeeze();
      });
      rows.push({ label, file: path.join(dir, f).replace(/\\/g, "/"), x: Array.from(await v.data()).map((n) => +n.toFixed(4)) });
      v.dispose();
    } catch (e) { skipped++; }
    if (rows.length % 100 === 0) console.log(rows.length, "images", ((Date.now() - t0) / rows.length).toFixed(0), "ms each");
  }
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ model: "mobilenet_v2_1.0_224 imagenet, penultimate", skipped, rows }));
console.log("wrote", rows.length, "skipped", skipped, "to", out);
