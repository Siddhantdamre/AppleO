# AppleO - Apple Leaf Disease Detection and Orchard Dashboard

[![Live Demo](https://img.shields.io/badge/Live_Demo-open-2DA44E?style=for-the-badge&logo=githubpages)](https://siddhantdamre.github.io/AppleO/)
[![Split audit](https://img.shields.io/badge/Split_leakage_audit-try_it-cf222e?style=for-the-badge)](https://siddhantdamre.github.io/AppleO/audit/)
[![Portfolio Guide](https://img.shields.io/badge/Portfolio-context-0969DA?style=for-the-badge&logo=github)](https://github.com/Siddhantdamre/Siddhantdamre/blob/main/PORTFOLIO.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

AppleO classifies apple leaf photos into four classes (apple scab, black rot, cedar apple rust, healthy) with a fine-tuned ResNet50, and looks up treatment advice for the predicted disease (`treatments.JSON`, with sources). A React/TypeScript dashboard frontend for orchard management (orchards, trees, scanned images, reports, AI chat) sits on top.

## Headline: can you trust the test accuracy?

Two things can make an image classifier look better, or behave worse, than it is. Neither shows up in a training log. This repo now ships a tool for each.

**1. Train/test leakage.** `data_split.py` splits *individual images* at random (70/15/15). If the source dataset already contains flipped, rotated or re-exposed copies of the same leaf, as many Kaggle plant-disease sets do, copies land on both sides, and test accuracy then rewards memorisation. The **[split-leakage audit](https://siddhantdamre.github.io/AppleO/audit/)** takes your `train/val/test/<class>/` folder in the browser (nothing is uploaded) and reports:

- the share of test and val images that are near-copies of a training image, under any flip or 90° rotation, per class;
- copies filed under a *different* class than their match (label noise);
- splits missing a class folder.

Click "Run on the synthetic example" to see it find 7 planted copies among 151 generated images, one of them filed under the wrong class.

**2. Label order.** Keras' `flow_from_directory` numbers classes alphabetically. `prediction_model.py` turned the predicted index back into a disease name using unsorted `os.listdir`, which is filesystem-dependent. On a machine that does not list alphabetically, a correct prediction would print the wrong disease and the wrong treatment advice. The fix (`sorted(...)`, directories only) is in `prediction_model.py` and `model_building.py`.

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
- **Python not re-run.** The label-order fix was made on a machine without Python and has not been executed.
- **Frontend is a flat file dump.** The React components, Next.js files and Python scripts all sit at the repository root, and no build was attempted in this update. `api.ts` expects a backend (`/api/orchards/`, `/api/trees/`, `/api/scanned-images/`) that is not in this repo.

## Pipeline

```mermaid
flowchart LR
    A[Kaggle apple leaf images] --> B[data_clean.py: 4 classes]
    B --> C[data_split.py: random 70/15/15 by image]
    C -. audit here .-> X[docs/audit: near-copies across splits?]
    C --> D[new_model.py: ResNet50 fine-tune + confusion matrix]
    D --> E[prediction_model.py: predict + treatment lookup]
    E --> F[treatments.JSON]
```

| Path | Purpose |
| --- | --- |
| `data_clean.py`, `data_split.py`, `data_preprocessing.py` | Class filtering, random split, resizing to 224×224. |
| `new_model.py` | ResNet50 (ImageNet weights) fine-tuning with augmentation, early stopping, confusion matrix, advice lookup. |
| `model_building.py` | Earlier small CNN baseline on preprocessed `.npy` arrays. |
| `prediction_model.py` | Single-image prediction and treatment advice. |
| `treatments.JSON` | Treatments and general advice per disease, with source links. |
| `docs/audit/` | Split-leakage and label-order audit (browser + Node tests). |
| `Dashboard.tsx`, `AdvancedAnalytics.tsx`, `AIChat.tsx`, `PredictionForm.tsx`, `ReportGenerator.tsx` | Dashboard frontend components. |
| `api.ts`, `AuthContext.tsx`, `Login.tsx` | API client and auth flow. |

Run the ML scripts in order (TensorFlow 2, OpenCV, scikit-learn). The scripts hard-code absolute Windows paths to the dataset, so edit `base_dir` at the top of each first:

```bash
python data_clean.py && python data_split.py
python new_model.py          # trains, evaluates, saves best_apple_disease_model.keras
python prediction_model.py   # predicts one image and prints advice
```

Note: `prediction_model.py` loads `apple_disease_model.keras`, which is the file the older CNN baseline (`model_building.py`) writes, not the ResNet50 checkpoint. Point `model_path` at `best_apple_disease_model.keras` to use the ResNet50 model.

## Roadmap

- Run the audit on the real split and publish the leak rate next to the test accuracy. If it is non-zero, re-split by source image (group split) and report both numbers.
- Commit the evaluation output (accuracy, confusion matrix) of `new_model.py`.
- Move the frontend into `src/`, add mock API fixtures, and deploy a clickable demo.

## License

MIT
