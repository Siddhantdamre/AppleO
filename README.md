# AppleO - Apple Leaf Disease Detection and Orchard Dashboard

[![Live Demo](https://img.shields.io/badge/Live_Demo-open-2DA44E?style=for-the-badge&logo=githubpages)](https://siddhantdamre.github.io/AppleO/)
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

## Limitations

- **Synthetic validation only.** The audit has not been run on the real apple dataset here: the data is not in the repo. Its accuracy on real photos is unmeasured.
- **What it misses.** Heavy crops, zooms or shifts (the kind `ImageDataGenerator` applies), and re-photographs of the same leaf from a new angle, change the 32×32 image too much to be caught. A clean report rules out exact and lightly edited copies, not every form of leakage.
- **No accuracy numbers.** There is no trained model, evaluation log or confusion matrix in the repository, so this README states no accuracy. `new_model.py` prints test accuracy and a confusion matrix when run.
- **Python only partly verified.** `ml/tests` checks that every script compiles, that the class-to-name mapping is sorted like Keras, that `treatments.json` covers exactly the trained classes with sourced advice, and that no script opens a file whose name only matches on a case-insensitive filesystem. Training and prediction themselves have not been run (no dataset or model here).
- **Frontend without a backend.** `frontend/` builds and shows its login page, but every screen calls an API at `localhost:8000` (`/api/orchards/`, `/api/trees/`, `/api/scanned-images/`, ...) that is not in this repo, so nothing past login works. The live demo is the audit page.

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
