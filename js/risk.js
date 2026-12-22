// Long-stay risk model in the browser: evaluates the tree ensemble exported by analysis/train_risk.py, and the two
// scorers stacked under it: the description (TF-IDF + logistic regression) and the first photo (logistic regression on the
// photo picker's 1,280 image features). A missing photo takes the training median, as in training.
// Format "care-cards-gbdt-1": per tree, internal nodes in arrays f (feature index), t (threshold), l / r (children);
// a child >= 0 is another internal node, a child < 0 is the leaf ~child in v. Prediction = sigmoid(slope * sum of leaves
// + intercept), with the Platt calibration fitted on held-out scores (slope 1, intercept 0 for an uncalibrated file).

export class RiskModel {
  constructor(json) {
    if (!json || !["care-cards-gbdt-1", "care-cards-gbdt-2"].includes(json.format) || json.objective !== "binary") {
      throw new Error("unsupported risk model file");
    }
    if (!Array.isArray(json.features) || !Array.isArray(json.trees) || json.trees.length === 0) {
      throw new Error("risk model file has no features or trees");
    }
    this.features = json.features;
    this.trees = json.trees;
    this.percentiles = Array.isArray(json.percentiles) ? json.percentiles : [];
    this.validation = json.validation || {};
    const cal = json.calibration || { slope: 1, intercept: 0 };
    if (!Number.isFinite(cal.slope) || !Number.isFinite(cal.intercept)) throw new Error("risk model calibration is not valid");
    this.calibration = cal;
    this.high = Number.isFinite(json.high_risk) ? json.high_risk : 0.45;
    this.index = new Map(this.features.map((name, i) => [name, i]));
    this.missing = json.missing || {};
    this.breeds = Array.isArray(json.breeds) ? json.breeds : [];
    if (json.text) {
      if (json.text.token_pattern !== "[a-z]+" || !json.text.sublinear_tf || json.text.norm !== "l2") throw new Error("unsupported text scorer");
      this.terms = new Map(Object.entries(json.text.terms));
      this.textBias = json.text.bias;
    }
    if (json.photo) {
      if (!Array.isArray(json.photo.weights) || json.photo.weights.length !== 1280) throw new Error("unsupported photo scorer");
      this.photoWeights = Float64Array.from(json.photo.weights);
      this.photoBias = json.photo.bias;
    }
  }

  static async load(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`could not load the risk model (${response.status})`);
    return new RiskModel(await response.json());
  }

  // features: object keyed by feature name, or an array in model order
  vector(features) {
    if (Array.isArray(features)) {
      if (features.length !== this.features.length) throw new Error("feature vector has the wrong length");
      return features.map(Number);
    }
    return this.features.map((name) => {
      const given = features[name];
      const value = (given === null || given === undefined) && name in this.missing ? this.missing[name] : Number(given);
      if (!Number.isFinite(value)) throw new Error(`feature ${name} is missing or not a number`);
      return value;
    });
  }

  raw(features) {
    const x = this.vector(features);
    let sum = 0;
    for (const tree of this.trees) {
      let k = tree.root;
      while (k >= 0) k = x[tree.f[k]] <= tree.t[k] ? tree.l[k] : tree.r[k];
      sum += tree.v[~k];
    }
    return sum;
  }

  // probability of not being adopted within 100 days
  predict(features) {
    return 1 / (1 + Math.exp(-(this.calibration.slope * this.raw(features) + this.calibration.intercept)));
  }

  // Description score: lowercase, words of a-z letters, 1 + ln(count) times idf, L2-normalised, dot the weights.
  textScore(description) {
    if (!this.terms) return null;
    const counts = new Map();
    for (const tok of String(description ?? "").toLowerCase().match(/[a-z]+/g) || []) {
      if (this.terms.has(tok)) counts.set(tok, (counts.get(tok) || 0) + 1);
    }
    let norm = 0;
    const vals = [];
    for (const [tok, c] of counts) {
      const [idf, w] = this.terms.get(tok);
      const v = (1 + Math.log(c)) * idf;
      vals.push([v, w]);
      norm += v * v;
    }
    if (norm === 0) return this.textBias;
    norm = Math.sqrt(norm);
    let s = this.textBias;
    for (const [v, w] of vals) s += (v / norm) * w;
    return s;
  }

  // First-photo score from the photo picker's 1,280 image features.
  photoScore(features) {
    if (!this.photoWeights) return null;
    if (!features || features.length !== this.photoWeights.length) throw new Error("photo features have the wrong length");
    let s = this.photoBias;
    for (let i = 0; i < features.length; i++) s += this.photoWeights[i] * features[i];
    return s;
  }

  // "likely to wait over 100 days": in the riskiest quarter of validation listings
  isHigh(probability) {
    return probability >= this.high;
  }

  // share of validation listings with a lower predicted risk (0..100)
  percentile(probability) {
    const p = this.percentiles;
    if (p.length < 2) return null;
    let lo = 0;
    let hi = p.length - 1;
    if (probability <= p[0]) return 0;
    if (probability >= p[hi]) return 100;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (p[mid] <= probability) lo = mid; else hi = mid;
    }
    const span = p[hi] - p[lo];
    return Math.round(lo + (span > 0 ? (probability - p[lo]) / span : 0));
  }
}
