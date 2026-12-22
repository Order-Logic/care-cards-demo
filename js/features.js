// Pet profile -> model features, care items and "what if" suggestions. Pure functions: no DOM, no storage.
// The feature mapping must match analysis/features.py (tests/parity.test.mjs and tests/app.test.mjs check it).

export const STATUS = { yes: "yes", no: "no", unsure: "unsure" };

// The 20 most common first breeds in the starter data, as in analysis/features.py (BreedID, species, name).
export const TOP_BREEDS = [
  [307, "dog", "Mixed breed"], [266, "cat", "Domestic short hair"], [265, "cat", "Domestic medium hair"], [299, "cat", "Tabby"],
  [264, "cat", "Domestic long hair"], [292, "cat", "Siamese"], [285, "cat", "Persian"], [141, "dog", "Labrador Retriever"],
  [205, "dog", "Shih Tzu"], [179, "dog", "Poodle"], [218, "dog", "Terrier"], [109, "dog", "Golden Retriever"], [254, "cat", "Calico"],
  [103, "dog", "German Shepherd"], [243, "cat", "American Shorthair"], [20, "dog", "Beagle"], [213, "dog", "Spitz"],
  [189, "dog", "Rottweiler"], [283, "cat", "Oriental Short Hair"], [247, "cat", "Bengal"],
];
export const MIXED_BREED = 307;
export const DEFAULT_BREED = { dog: 307, cat: 266 };
const BREED_SPECIES = new Map(TOP_BREEDS.map(([id, species]) => [id, species]));

// The profile's breed id: 0 is "another breed"; older profiles only say whether the pet is mixed.
export function breedOf(p) {
  if (p.breed !== undefined && p.breed !== null && p.breed !== "") return Number(p.breed);
  return p.mixedBreed ? MIXED_BREED : 0;
}

// A profile is what the Care Cards form collects (and what demo_pets.json stores).
export function validateProfile(p) {
  const errors = [];
  const num = (key, lo, hi) => {
    const v = Number(p[key]);
    if (!Number.isFinite(v) || v < lo || v > hi) errors.push(`${key} must be between ${lo} and ${hi}`);
  };
  if (!p || typeof p !== "object") return ["profile is missing"];
  if (!["dog", "cat"].includes(p.species)) errors.push("species must be dog or cat");
  if (!["male", "female", "group"].includes(p.gender)) errors.push("gender must be male, female or group");
  num("ageMonths", 0, 300); num("size", 1, 4); num("fur", 1, 3); num("health", 1, 3); num("quantity", 1, 20);
  num("fee", 0, 5000); num("photos", 0, 30); num("videos", 0, 10); num("rescuerListings", 1, 5000);
  for (const k of ["vaccinated", "dewormed", "sterilized"]) {
    if (!Object.values(STATUS).includes(p[k])) errors.push(`${k} must be yes, no or unsure`);
  }
  if (typeof p.description !== "string") errors.push("description must be text");
  const breed = breedOf(p);
  if (breed !== 0 && !BREED_SPECIES.has(breed)) errors.push("breed is not in the list");
  else if (breed !== 0 && ["dog", "cat"].includes(p.species) && BREED_SPECIES.get(breed) !== p.species) errors.push(`that breed is not a ${p.species} breed`);
  for (const k of ["photoScore", "photoAppeal"]) if (p[k] !== undefined && p[k] !== null && !Number.isFinite(Number(p[k]))) errors.push(`${k} must be a number`);
  return errors;
}

// model (optional): a RiskModel; with it, the stacked scores are added (description, first photo, photo appeal).
export function toFeatures(p, model = null) {
  const errors = validateProfile(p);
  if (errors.length) throw new Error(errors.join("; "));
  const flag = (v) => (v ? 1 : 0);
  const breed = breedOf(p);
  const f = {
    age_months: Number(p.ageMonths),
    is_dog: flag(p.species === "dog"),
    is_female: flag(p.gender === "female"),
    is_group: flag(p.gender === "group"),
    size: Number(p.size),
    fur: Number(p.fur),
    health: Number(p.health),
    quantity: Number(p.quantity),
    fee: Number(p.fee),
    photos: Number(p.photos),
    videos: Number(p.videos),
    mixed_breed: flag(breed === MIXED_BREED),
    desc_len: p.description.length,
    kl_selangor: flag(p.klSelangor),
    rescuer_listings: Number(p.rescuerListings),
    vacc_yes: flag(p.vaccinated === "yes"), vacc_unsure: flag(p.vaccinated === "unsure"),
    dewormed_yes: flag(p.dewormed === "yes"), dewormed_unsure: flag(p.dewormed === "unsure"),
    sterilized_yes: flag(p.sterilized === "yes"), sterilized_unsure: flag(p.sterilized === "unsure"),
  };
  for (const [id] of TOP_BREEDS) f[`breed_${id}`] = flag(breed === id);
  if (model && model.index.has("text_score")) {
    f.text_score = model.textScore(p.description);
    f.photo_score = p.photoScore ?? null;     // null: no photo scored yet, so the model uses the training median
    f.photo_appeal = p.photoAppeal ?? null;
  }
  return f;
}

// Care items a profile still needs, priced from the config. overrides: { itemKey: price } from the rescuer.
export function careItems(p, costs, overrides = {}) {
  const errors = validateProfile(p);
  if (errors.length) throw new Error(errors.join("; "));
  const species = p.species;
  const items = [];
  const add = (key, qty = 1, note = "") => {
    const def = costs.items[key];
    if (!def) throw new Error(`no price for ${key}`);
    const unit = overrides[key] !== undefined ? Number(overrides[key]) : def[species];
    if (!Number.isFinite(unit) || unit < 0) throw new Error(`price of ${key} is not valid`);
    const label = key === "sterilization" ? ({ female: "Spay", male: "Neuter" }[p.gender] || def.label) : def.label;
    items.push({ key, label, qty, unit, amount: unit * qty * Number(p.quantity), why: def.why, note });
  };
  if (p.sterilized === "no") add("sterilization");
  if (p.vaccinated === "no") {
    const young = Number(p.ageMonths) < costs.items.vaccination.young_months;
    add("vaccination", young ? costs.items.vaccination.young_doses : 1, young ? "starter course" : "");
  }
  if (p.dewormed === "no") add("deworming");
  if ([p.sterilized, p.vaccinated, p.dewormed].includes("unsure")) add("health_check");
  if (Number(p.health) === 2) add("injury_care");
  return items;
}

export function goal(items) {
  return items.reduce((s, it) => s + it.amount, 0);
}

// Changes a rescuer can make today, each scored with the model: returns those that lower the risk, best first.
export function whatIf(model, p) {
  const base = model.predict(toFeatures(p, model));
  const ideas = [];
  const tryChange = (label, change) => {
    const q = { ...p, ...change };
    if (validateProfile(q).length) return;
    const risk = model.predict(toFeatures(q, model));
    if (risk < base - 0.005) ideas.push({ label, risk, drop: base - risk });
  };
  if (p.photos < 6) tryChange(`Add ${6 - p.photos} more photo${6 - p.photos === 1 ? "" : "s"}`, { photos: 6 });
  if (p.videos === 0) tryChange("Add a short video", { videos: 1 });
  if (p.description.length < 400) tryChange("Write a fuller description (about 400 characters)", { description: p.description.padEnd(400, ".") });
  if (p.fee > 0) tryChange("Waive the adoption fee", { fee: 0 });
  return ideas.sort((a, b) => b.drop - a.drop);
}
