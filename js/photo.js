// Photo picker: scores a photo's appeal (predicted Pawpularity, 0-100) in the browser.
// MobileNetV2 (ONNX, cut at the pooled features) runs in ONNX Runtime Web (WebAssembly, one thread, no server);
// a linear head trained by analysis/train_photo.py maps the 1,280 features to the score. Loaded only when needed.

let loading = null;

export function loadPicker(base = new URL("..", import.meta.url).href) {
  loading ??= (async () => {
    const ort = await import(new URL("vendor/onnxruntime-web/ort.wasm.min.mjs", base).href);
    ort.env.wasm.wasmPaths = new URL("vendor/onnxruntime-web/", base).href;
    ort.env.wasm.numThreads = 1;   // threads need cross-origin isolation, which static hosting may not give
    const head = await (await fetch(new URL("model/photo/head.json", base))).json();
    if (head.format !== "care-cards-photo-head-1" || head.weights?.length !== 1280) throw new Error("unsupported photo model");
    const session = await ort.InferenceSession.create(new URL(`model/photo/${head.model}`, base).href, { executionProviders: ["wasm"] });
    return new Picker(ort, session, head);
  })();
  loading.catch(() => { loading = null; });   // a failed load can be retried
  return loading;
}

class Picker {
  constructor(ort, session, head) {
    this.ort = ort; this.session = session; this.head = head;
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.canvas.height = head.size;
  }

  // img: a loaded HTMLImageElement, ImageBitmap or canvas
  tensor(img) {
    const n = this.head.size, ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, s = Math.min(w, h);
    if (!s) throw new Error("the photo has no size");
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, Math.floor((w - s) / 2), Math.floor((h - s) / 2), s, s, 0, 0, n, n);
    const px = ctx.getImageData(0, 0, n, n).data, out = new Float32Array(3 * n * n), plane = n * n;
    const [m0, m1, m2] = this.head.mean, [s0, s1, s2] = this.head.std;
    for (let i = 0; i < plane; i++) {
      out[i] = (px[4 * i] / 255 - m0) / s0;
      out[plane + i] = (px[4 * i + 1] / 255 - m1) / s1;
      out[2 * plane + i] = (px[4 * i + 2] / 255 - m2) / s2;
    }
    return new this.ort.Tensor("float32", out, [1, 3, n, n]);
  }

  // the photo's 1,280 image features (also used by the risk model's photo score)
  async embed(img) {
    const res = await this.session.run({ [this.head.input]: this.tensor(img) });
    return Float32Array.from(res[this.session.outputNames[0]].data);
  }

  // predicted appeal (Pawpularity, 0-100) from image features
  appeal(features) {
    return appealFromFeatures(this.head, features);
  }

  async score(img) {
    return this.appeal(await this.embed(img));
  }

  // share of the 9,912 training photos with a lower predicted score (0..100)
  percentile(score) {
    const p = this.head.percentiles;
    let i = 0;
    while (i < p.length - 1 && p[i + 1] <= score) i++;
    return i;
  }
}

export function appealFromFeatures(head, features) {
  const w = head.weights;
  if (!features || features.length !== w.length) throw new Error("photo features have the wrong length");
  let s = head.bias;
  for (let i = 0; i < w.length; i++) s += w[i] * features[i];
  return s;
}

export function loadImageEl(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("the photo could not be opened"));
    img.src = src;
  });
}
