# Care Cards: live demo

Fund the exact care a waiting pet needs, and see the receipt. An entry for the PetFinder.my
[AI Fur Good](https://www.kaggle.com/competitions/petfinder-ai-fur-good) hackathon.

This repository holds only the static demo site, served by GitHub Pages. Everything runs in the browser: the
long-stay risk model (a JSON tree ensemble with its description and photo scorers), the photo picker (MobileNetV2 in
ONNX Runtime Web) and the safeguards. There is no server, so hosting costs nothing.

- **Demo pets are fictional**, with photos from Unsplash (see `img/CREDITS.md`).
- **Payments are simulated.** No money moves; the demo keeps its state in your browser's local storage ("Reset demo
  data" on the Impact page clears it).
- The analysis, notebook, tests and model training live in the main project repository.

Run it locally with any static server, for example:

```bash
python3 -m http.server 8000
```

## Licences

- Code: Apache License 2.0 (`LICENSE`).
- `vendor/onnxruntime-web`: ONNX Runtime Web 1.22.0, MIT (`vendor/onnxruntime-web/LICENSE`).
- `model/photo/mobilenetv2-features.onnx`: MobileNetV2 from the ONNX Model Zoo, Apache-2.0, cut after pooling.
- Models trained on the PetFinder.my competition data, published as the competition hosts allowed. No competition
  photos or listings are included.
- Photos: Unsplash License (`img/CREDITS.md`).
