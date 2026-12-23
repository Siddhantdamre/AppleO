# AppleO - Apple Leaf Disease Detection and Orchard Dashboard

[![Live Demo](https://img.shields.io/badge/Live_Demo-open-2DA44E?style=for-the-badge&logo=githubpages)](https://siddhantdamre.github.io/AppleO/)
[![Dashboard demo](https://img.shields.io/badge/Dashboard_demo-no_backend-2e7d32?style=for-the-badge&logo=githubpages)](https://siddhantdamre.github.io/AppleO/dashboard/)
[![Field check](https://img.shields.io/badge/Lab_to_field-check_a_photo-1a7f37?style=for-the-badge)](https://siddhantdamre.github.io/AppleO/field/)
[![Split audit](https://img.shields.io/badge/Split_leakage_audit-try_it-cf222e?style=for-the-badge)](https://siddhantdamre.github.io/AppleO/audit/)
[![Portfolio Guide](https://img.shields.io/badge/Portfolio-context-0969DA?style=for-the-badge&logo=github)](https://github.com/Siddhantdamre/Siddhantdamre/blob/main/PORTFOLIO.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

AppleO classifies apple leaf photos into four classes (apple scab, black rot, cedar apple rust, healthy) with a fine-tuned ResNet50, and looks up treatment advice for the predicted disease (`ml/treatments.json`, with sources). `frontend/` is a React + MUI orchard dashboard that type-checks and builds, but the backend it calls is not in this repo.

```
ml/                 training, prediction, treatments.json, tests/ (no TensorFlow needed)
docs/audit/         split-leakage audit: browser page + Node tests (published on GitHub Pages)
frontend/           React (Create React App) + MUI dashboard: npm ci && npm run build; needs a backend at :8000
frontend-legacy/    an unrelated Next.js scaffold that was mixed into this repo, kept for reference
```

## Lab to field: what a PlantVillage model does on photos from real settings

[**Try the field-readiness checker**](https://siddhantdamre.github.io/AppleO/field/): drop in a leaf photo. It first says whether the photo looks like anything the model was trained on, then gives its guess. Everything runs in the browser.

Nearly every apple-disease model, including this repo's ResNet50, is trained on PlantVillage: lab photos of one leaf on a plain background. Field photos look different. I wrote down predictions before computing anything ([`field/PREREGISTRATION.md`](field/PREREGISTRATION.md), commit 025cd888), then measured. Setup: frozen ImageNet MobileNet v2 features (1,280 numbers per photo) and a logistic regression. The three classes both datasets share are scab, cedar apple rust and healthy. Data: PlantVillage, 2,550 apple photos; [PlantDoc](https://github.com/pratikkayal/PlantDoc-Dataset) (CC BY 4.0), 273 apple photos taken in real settings.

| Trained on → tested on | Photos | Accuracy (95% interval) | Predicted beforehand |
|---|---|---|---|
| PlantVillage → PlantVillage held-out | 510 | **98.6%** (97.2–99.3) | ≥ 97% ✓ |
| PlantVillage → PlantDoc test | 29 | **48.3%** (31–66) | 40–60% ✓ |
| PlantVillage → all PlantDoc apple photos | 273 | **49.1%** (43–55) | (not pre-registered) |
| PlantDoc train → PlantDoc test | 29 | **69.0%** (51–83) | 65–80% ✓ |
| PlantVillage + PlantDoc → PlantDoc test | 29 | **72.4%** (54–85) | +0 to +5 points over PlantDoc-only ✓ (+3.4) |

What this shows:

- **The lab score is mostly background.** Using only the four 16×16 corner patches of each PlantVillage photo (24 colour numbers, almost no leaf), a classifier names the class with **87%** balanced accuracy over the three classes (chance 33%), and **75%** over all four apple classes. This repeats, on the apple classes, the bias Noyan (2022, arXiv:2206.04374) found across PlantVillage ([`field/shortcut.mjs`](field/shortcut.mjs)). A 98.6% lab accuracy is not evidence that a model recognises the disease.
- **On field photos the lab model gets half its answers wrong.** 49.1% over all 273 PlantDoc photos (chance is 33%). It calls **72 of 91 healthy field leaves "scab"**: in an orchard, that is a spray recommendation for a leaf that needs none.
- **A fix with no labels.** Standardising the features with the mean and spread of the unlabelled field photos, instead of the lab photos, lifts the same model from 49.1% to **65.2%** (59–71) over all 273. It needs a batch of orchard photos but none of their labels.
- **Lab photos help most when field photos are scarce.** Field photos per class → accuracy on the PlantDoc test split (mean of 20 draws), field-only vs lab+field: 1 → 42% vs 52%; 5 → 52% vs 59%; 20 → 62% vs 66%; 40 → 69% vs 69%. With all PlantDoc photos (5-fold CV, 273 photos) adding lab photos changes little (76.9% vs 78.0%).
- **The model can tell when it is out of its depth.** Distance to the nearest training-class centre separates PlantVillage test photos from PlantDoc photos with AUROC **0.978** (predicted > 0.95). The checker uses this to warn before it guesses.

Limits: PlantDoc's apple test split is 29 photos, so those rows have wide intervals; the 273-photo rows are the firmer numbers. PlantDoc was collected from web images and has some label errors. One frozen feature extractor, three classes, no field trial. The learning curve, the 273-photo rows and the re-standardisation were added after the pre-registration and are labelled that way.

**A bug the browser test caught, and the fix.** The first run fed full-size photos straight into MobileNet. On a 16-megapixel PlantDoc photo, the browser (WebGL) and Node (WASM) produced slightly different features, and the over-fitted classifier called the same rust leaf rust (99%) in Node and healthy (89%) in the browser. Every photo now goes through the same area-average downscale to 256 px first ([`docs/field/prep.mjs`](docs/field/prep.mjs)). The deployed model's L2 strength is chosen by 5-fold CV on field photos (0.01). All numbers above are from the corrected run; the first-run numbers and the change are recorded in the pre-registration file. The same photo now scores rust 94.5% in Node and 95% in the browser.

```bash
cd field && npm install           # tfjs (WASM backend), MobileNet, jpeg-js; no native modules
node features.mjs ../data/feat/pv.json scab=<PlantVillage>/Apple___Apple_scab rust=... healthy=...
node eval.mjs ../data/feat/pv.json ../data/feat/pd.json ../data/feat/eval.json
node shortcut.mjs <PlantVillage raw/color> ../data/feat/shortcut.json
node export.mjs ../data/feat/pv.json ../data/feat/pd.json ../data/feat/eval.json ../data/feat/shortcut.json ../docs/field
node --test field.test.mjs        # 3 tests
```

## Headline: can you trust the test accuracy?

Two things can make an image classifier look better, or behave worse, than it is. Neither shows up in a training log. This repo now ships a tool for each.

**1. Train/test leakage.** `ml/data_split.py` splits *individual images* at random (70/15/15). If the source dataset already contains flipped, rotated or re-exposed copies of the same leaf, as many Kaggle plant-disease sets do, copies land on both sides, and test accuracy then rewards memorisation. The **[split-leakage audit](https://siddhantdamre.github.io/AppleO/audit/)** takes your `train/val/test/<class>/` folder in the browser (nothing is uploaded) and reports:

- the share of test and val images that are near-copies of a training image, under any flip or 90° rotation, per class;
- copies filed under a *different* class than their match (label noise);
- splits missing a class folder.

Click "Run on the synthetic example" to see it find 7 planted copies among 151 generated images, one of them filed under the wrong class.

**2. Label order.** Keras' `flow_from_directory` numbers classes alphabetically. `ml/prediction_model.py` turned the predicted index back into a disease name using unsorted `os.listdir`, which is filesystem-dependent. On a machine that does not list alphabetically, a correct prediction would print the wrong disease and the wrong treatment advice. The fix (`sorted(...)`, directories only) is in `prediction_model.py` and `model_building.py`.

## How the audit works, and how well

1. **Candidates.** A 64-bit perceptual hash (2-D DCT, 8×8 lowest frequencies) of all 8 flips and rotations of each query image, looked up in a multi-index table of 8 bands × 8 bits. By the pigeonhole principle, any pair within 7 bits shares a band, so this stage cannot miss a pair inside its bit budget. A test checks this against brute force.
2. **Verification.** Normalised cross-correlation of 32×32 standardised grayscale grids under the matching symmetry, with a default threshold of 0.985.

Why two stages: a centred leaf on a plain background looks alike to any global hash. On the synthetic set, *distinct* leaves sit 2–4 bits apart, the same range as true copies. Hashing alone would flag most of the dataset, and pixel correlation separates the two groups.

Measured on the generated synthetic dataset only: on seeds 4–10, which were not used to pick the threshold, it found **49 of 49** planted copies (flips, 90° rotations, +15% exposure, per-pixel noise) with **0 false flags**. The highest-scoring distinct pair reached 0.981 against the 0.985 threshold, so the margin is thin. The page shows a histogram of best-match similarity so you can see where the gap falls on your own data and move the threshold.

```bash
cd docs/audit
npm test        # 7 tests, Node 20+, no dependencies
npx serve .     # or any static server, then open the printed URL (ES modules need http://)
```

## The dashboard, without a backend: a keyless demo mode

`npm run build:demo` (in `frontend/`) builds the orchard dashboard with an axios adapter that answers every API call in the browser (`frontend/src/services/demo/`), into `docs/dashboard/` for GitHub Pages. Sign in with any name. The data is a seeded, synthetic orchard: 60 trees in 5 blocks, one scouting inspection per tree per month for a year. Every count, trend and report is computed from those records. Three things it deliberately does not do:

- **No diagnosis.** The trained ResNet50 is not in the repo, so "Predict Disease" runs only input checks (leaf-green coverage, blur, clipping) and says whether a deployed model should be shown the photo.
- **No fake NDVI.** NDVI needs a near-infrared band, and an RGB photo has none. The "NDVI" tab reports VARI, a visible-band greenness index, and is labelled as VARI.
- **No invented confidence.** Scouting records have no model confidence, so the report shows n/a.

**The anomaly detector, and what it can and cannot see.** A disease cluster is planted in one block (Riverside B, May 2026). The detector compares each block with the *other blocks in the same month*, with a one-sided exact binomial test, Bonferroni-corrected over the 60 block-months. Comparing a block with its own past would raise an alarm every scab season. On 200 seeded worlds per row (`src/services/demo/demo.test.ts` pins these numbers):

| share of the block infected | detected (this detector) | false alarms, 200 orchard-years | detected (fixed 20% bar) | false alarms (fixed 20% bar) |
|---|---|---|---|---|
| 30% | 27 / 200 | 3 | 181 / 200 | 531 |
| 50% | 104 / 200 | 2 | 198 / 200 | 527 |
| 70% | 172 / 200 | 4 | 200 / 200 | 510 |
| 90% | 198 / 200 | 4 | 200 / 200 | 522 |
| no outbreak | n/a | 1 | n/a | 563 |

The trade-off is plain: with 12 trees per block, the corrected test needs most of a block infected before it reliably fires, while the fixed bar catches outbreaks early but raises 2.5 to 2.8 false alarms per orchard-year. Larger blocks or more frequent scouting are what would move this, not a cleverer threshold. All of this is on synthetic data with a made-up seasonal model.

```bash
cd frontend && npm ci
npm run test:ci      # 18 tests: detector, power curve, image checks, assistant, demo sign-in smoke test
npm run build:demo   # writes docs/dashboard/; serve docs/ and open /dashboard/
```

## Limitations

- **Synthetic validation only.** The audit has not been run on the real apple dataset here: the data is not in the repo. Its accuracy on real photos is unmeasured.
- **What it misses.** Heavy crops, zooms or shifts (the kind `ImageDataGenerator` applies), and re-photographs of the same leaf from a new angle, change the 32×32 image too much to be caught. A clean report rules out exact and lightly edited copies, not every form of leakage.
- **No accuracy numbers.** There is no trained model, evaluation log or confusion matrix in the repository, so this README states no accuracy. `new_model.py` prints test accuracy and a confusion matrix when run.
- **Python only partly verified.** `ml/tests` checks that every script compiles, that the class-to-name mapping is sorted like Keras, that `treatments.json` covers exactly the trained classes with sourced advice, and that no script opens a file whose name only matches on a case-insensitive filesystem. Training and prediction themselves have not been run (no dataset or model here).
- **Frontend without a backend.** Outside demo mode, `frontend/` calls an API at `localhost:8000` that is not in this repo. Demo mode covers every screen with synthetic data; the image checks run in the browser but have not been tried on real leaf photos, and their thresholds are heuristic, not tuned.

## Pipeline

```mermaid
flowchart LR
    A[Kaggle apple leaf images] --> B[ml/data_clean.py: 4 classes]
    B --> C[ml/data_split.py: random 70/15/15 by image]
    C -. audit here .-> X[docs/audit: near-copies across splits?]
    C --> D[ml/new_model.py: ResNet50 fine-tune + confusion matrix]
    D --> E[ml/prediction_model.py: predict + treatment lookup]
    E --> F[ml/treatments.json]
```

| Path | Purpose |
| --- | --- |
| `ml/data_clean.py`, `ml/data_split.py`, `ml/data_preprocessing.py` | Class filtering, random split, resizing to 224×224. |
| `ml/new_model.py` | ResNet50 (ImageNet weights) fine-tuning with augmentation, early stopping, confusion matrix, advice lookup. |
| `ml/model_building.py` | Earlier small CNN baseline on preprocessed `.npy` arrays. |
| `ml/prediction_model.py` | Single-image prediction and treatment advice. |
| `ml/treatments.json` | Treatments and general advice per disease, with source links. |
| `ml/tests/` | Consistency checks that run without TensorFlow (`python -m unittest discover -s ml/tests`). |
| `docs/audit/` | Split-leakage and label-order audit (browser + Node tests). |
| `frontend/` | Orchard dashboard (React, MUI, Recharts): `cd frontend && npm ci && npm run build`. |
| `frontend-legacy/nextjs-suite/` | Next.js "AI/ML Application Suite" scaffold, unrelated to apples; its `components/` and `lib/` folders are missing. |

Run the ML scripts in order (TensorFlow 2, OpenCV, scikit-learn). The scripts hard-code absolute Windows paths to the dataset, so edit `base_dir` at the top of each first:

```bash
cd ml
python data_clean.py && python data_split.py
python new_model.py          # trains, evaluates, saves best_apple_disease_model.keras
python prediction_model.py   # predicts one image and prints advice
```

Note: `prediction_model.py` loads `apple_disease_model.keras`, which is the file the older CNN baseline (`model_building.py`) writes, not the ResNet50 checkpoint. Point `model_path` at `best_apple_disease_model.keras` to use the ResNet50 model.

## Roadmap

- Run the audit on the real split and publish the leak rate next to the test accuracy. If it is non-zero, re-split by source image (group split) and report both numbers.
- Commit the evaluation output (accuracy, confusion matrix) of `new_model.py`.
- Add a mock-API mode to `frontend/` (fixtures for the endpoints in `src/services/api.ts`) so the dashboard can be deployed as a clickable demo, or connect it to a small FastAPI wrapper around `ml/prediction_model.py`.
- Delete `frontend-legacy/` once nothing in it is needed.

## License

MIT
