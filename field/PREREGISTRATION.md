# Predictions written before any result (2026-12-23)

Question: does an apple-leaf disease classifier trained on lab photos (PlantVillage: one leaf, plain
background, controlled light) work on photos taken in the field (PlantDoc: leaves on trees, clutter,
mixed light)? Published work says it does not: Mohanty et al. (2016) report about 31% accuracy when
their PlantVillage model is shown images from other sources, and the PlantDoc paper (Singh et al. 2020)
reports a large drop for PlantVillage-trained models on PlantDoc.

Setup, fixed before running:
- Classes common to both sets: apple scab, cedar apple rust, healthy (PlantDoc has no black rot).
- Features: MobileNet v2 (ImageNet weights, frozen), 1280-d penultimate layer, 224x224 input.
- Classifier: multinomial logistic regression on the features.
- PlantVillage split: 80/20 by image, seed 1 (PlantVillage has near-duplicate photos of one leaf, so
  in-domain accuracy is an upper bound).
- PlantDoc: the dataset's own train/test folders. PlantDoc test is used once for each model below.

Predictions (accuracy on the 3 shared classes; chance is about 33%):

| Train on | Test on | Prediction |
|---|---|---|
| PlantVillage | PlantVillage held-out 20% | at least 97% |
| PlantVillage | PlantDoc test | 40% to 60% |
| PlantDoc train only | PlantDoc test | 65% to 80% |
| PlantVillage + PlantDoc train | PlantDoc test | 0 to 5 points above PlantDoc-only |

A "does this photo look like the training data?" score (distance from PlantVillage features) will
separate PlantVillage test photos from PlantDoc test photos with AUROC above 0.95.

Whatever the numbers are, the README will report them next to these predictions.
