// Care Cards state: pets, their care items, gifts, receipts and the review queue. Kept in localStorage for the demo; the
// same operations map one-to-one onto a small backend (see docs/ARCHITECTURE.md). Payments are simulated and labelled.
// Safeguards (app/js/safeguards.js) run inside these operations, so the UI cannot skip them.

import { RULES, priceFlags, openCardLimit, checkGift, checkReceipt } from "./safeguards.js";

const KEY = "care-cards-state-v1";
export const MIN_GIFT = 5;

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

export function newState() {
  return { version: 1, pets: [], gifts: [], held: [], createdAt: new Date().toISOString() };
}

export function loadState(storage, demoPets = []) {
  let state = null;
  try {
    const raw = storage.getItem(KEY);
    if (raw) state = JSON.parse(raw);
  } catch (e) {
    console.warn("saved Care Cards state was unreadable; starting fresh", e);
  }
  if (!state || state.version !== 1 || !Array.isArray(state.pets)) state = newState();
  if (!Array.isArray(state.held)) state.held = [];
  if (!Array.isArray(state.gifts)) state.gifts = [];
  const have = new Set(state.pets.map((p) => p.id));
  for (const d of demoPets) if (!have.has(d.id)) state.pets.push(structuredClone(d));
  return state;
}

export function saveState(storage, state) {
  try {
    storage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    console.warn("could not save Care Cards state (storage full?)", e);
    return false;
  }
}

export function resetState(storage) {
  storage.removeItem(KEY);
}

export const isLive = (pet) => !pet.status || pet.status === "live";

function rescuerStanding(state, rescuer) {
  const mine = state.pets.filter((p) => p.rescuer === rescuer && p.source === "rescuer");
  return {
    open: mine.filter((p) => p.status !== "refused" && p.items.some((i) => i.status !== "done")).length,
    checked: mine.some((p) => p.items.some((i) => i.status === "done" && i.proof?.check === "passed")),
  };
}

// Publishes a card. Items priced far above the clinic list put the card in the review queue instead of live.
export function addPet(state, { name, profile, items, risk, photo = null, rescuer = "You", note = "", place = "", costs = null }) {
  if (!name || !String(name).trim()) throw new Error("the pet needs a name");
  if (!Array.isArray(items) || items.length === 0) throw new Error("a Care Card needs at least one care item");
  const standing = rescuerStanding(state, rescuer);
  const limit = openCardLimit(standing.open, standing.checked);
  if (!limit.allowed) {
    throw new Error(`you already have ${standing.open} open cards. Until one of your receipts has been checked, the limit is ${limit.limit}; add a receipt first`);
  }
  const flags = costs ? priceFlags(items, costs, profile.species) : [];
  const pet = {
    id: uid("pet"), name: String(name).trim().slice(0, 40), profile, risk, photo, rescuer, source: "rescuer", days: 0,
    note: String(note).slice(0, 80), place: String(place).slice(0, 40), createdAt: new Date().toISOString(),
    status: flags.length ? "review" : "live", reasons: flags.map((f) => f.reason),
    items: items.map((it) => ({ ...it, raised: 0, status: "open", proof: null })),
  };
  state.pets.unshift(pet);
  return pet;
}

export function findItem(state, petId, key) {
  const pet = state.pets.find((p) => p.id === petId);
  if (!pet) throw new Error("pet not found");
  const item = pet.items.find((i) => i.key === key);
  if (!item) throw new Error("care item not found");
  return { pet, item };
}

export function remaining(item) {
  return Math.max(0, item.amount - item.raised);
}

function validGift(pet, item, amount, tipPercent) {
  if (!isLive(pet)) throw new Error("this card is not open for gifts");
  const left = remaining(item);
  const a = Math.round(Number(amount) * 100) / 100;
  if (item.status !== "open" || left <= 0) throw new Error("this item is already fully funded");
  if (!Number.isFinite(a) || a < Math.min(MIN_GIFT, left) || a > left) throw new Error(`gift must be between RM${Math.min(MIN_GIFT, left)} and RM${left}`);
  const t = Number(tipPercent);
  if (!Number.isFinite(t) || t < 0 || t > 30) throw new Error("tip must be between 0% and 30%");
  return { a, t };
}

function credit(state, gift, item, at) {
  item.raised = Math.round((item.raised + gift.amount) * 100) / 100;
  if (remaining(item) <= 0) { item.status = "funded"; item.fundedAt = new Date(at).toISOString(); }
  state.gifts.push(gift);
}

// Records a (simulated) gift after the gift checks. The tip goes to PetFinder.my, on top of the gift.
// meta: { device, formSeconds, honeypot, now (ms) }. Returns { gift, pet, item, held, reasons }; a held gift is not counted.
export function fund(state, petId, key, amount, tipPercent, donor = "Anonymous", meta = {}) {
  const { pet, item } = findItem(state, petId, key);
  const { a, t } = validGift(pet, item, amount, tipPercent);
  const now = Number.isFinite(meta.now) ? meta.now : Date.now();
  const recent = [...state.gifts, ...state.held].map((g) => ({ device: g.device, amount: g.amount, at: Date.parse(g.at) }));
  const check = checkGift({ amount: a, device: meta.device, at: now, formSeconds: meta.formSeconds ?? Infinity, honeypot: meta.honeypot }, recent);
  if (check.status === "blocked") throw new Error("this gift could not be accepted");
  const gift = { id: uid("gift"), petId, key, amount: a, tip: Math.round(a * t) / 100, donor: String(donor || "Anonymous").slice(0, 40),
    at: new Date(now).toISOString(), device: meta.device || null, simulated: true };
  if (check.status === "held") {
    state.held.push({ ...gift, reasons: check.reasons });
    return { gift, pet, item, held: true, reasons: check.reasons };
  }
  credit(state, gift, item, now);
  return { gift, pet, item, held: false, reasons: [] };
}

function receiptsIn(state, except) {
  return state.pets.flatMap((p) => p.items.filter((i) => i !== except && i.proof?.receipt).map((i) => ({ ...i.proof.receipt, label: `${p.name}'s ${i.label.toLowerCase()}` })));
}

// The rescuer adds the vet receipt: { clinic, amount, date (YYYY-MM-DD), hash, image }. Receipts that pass the checks
// complete the item (and release the money, in production); the rest wait for a person. Returns { pet, item, check }.
export function addProof(state, petId, key, receipt, { now = Date.now() } = {}) {
  const { pet, item } = findItem(state, petId, key);
  if (item.status !== "funded") throw new Error("a receipt can only be added to a fully funded item");
  if (!receipt || typeof receipt !== "object") throw new Error("add the receipt details");
  const r = { clinic: String(receipt.clinic || "").trim().slice(0, 80), amount: Number(receipt.amount), date: String(receipt.date || ""), hash: receipt.hash || null };
  const check = checkReceipt(r, item, receiptsIn(state, item), { fundedOn: item.fundedAt ? item.fundedAt.slice(0, 10) : null, today: day(now) });
  const when = r.date ? new Date(`${r.date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
  item.proof = { receipt: r, image: receipt.image || null, note: [r.clinic, when].filter(Boolean).join(", ").slice(0, 120), at: new Date(now).toISOString(),
    check: check.status === "ok" ? "passed" : "review", reasons: check.reasons };
  item.status = check.status === "ok" ? "done" : "review";
  return { pet, item, check };
}

// ---------- the review queue: what a PetFinder.my reviewer sees ----------
export function reviewQueue(state) {
  const q = [];
  for (const p of state.pets) {
    if (p.status === "review") q.push({ kind: "card", id: p.id, title: `${p.name}'s card`, reasons: p.reasons || [] });
    for (const i of p.items) if (i.status === "review") q.push({ kind: "receipt", id: `${p.id}|${i.key}`, title: `Receipt for ${p.name}'s ${i.label.toLowerCase()}`, reasons: i.proof?.reasons || [] });
  }
  for (const g of state.held) {
    const pet = state.pets.find((p) => p.id === g.petId), item = pet?.items.find((i) => i.key === g.key);
    q.push({ kind: "gift", id: g.id, title: `RM${g.amount} gift for ${pet ? `${pet.name}'s ${item?.label.toLowerCase() || "care"}` : "a pet"}`, reasons: g.reasons || [] });
  }
  return q;
}

// approve = true lets it through; false refuses it. Returns a sentence saying what happened.
export function decide(state, kind, id, approve) {
  if (kind === "card") {
    const pet = state.pets.find((p) => p.id === id && p.status === "review");
    if (!pet) throw new Error("that card is not waiting for review");
    pet.status = approve ? "live" : "refused";
    return approve ? `${pet.name}'s card is live.` : `${pet.name}'s card was refused; the rescuer is told why.`;
  }
  if (kind === "receipt") {
    const [petId, key] = id.split("|");
    const { pet, item } = findItem(state, petId, key);
    if (item.status !== "review") throw new Error("that receipt is not waiting for review");
    if (approve) { item.status = "done"; item.proof.check = "approved"; return `Receipt approved: ${pet.name}'s ${item.label.toLowerCase()} is done.`; }
    item.status = "funded"; item.proof = null;
    return `Receipt refused: the money stays held and the rescuer is asked for a clearer receipt.`;
  }
  if (kind === "gift") {
    const i = state.held.findIndex((g) => g.id === id);
    if (i < 0) throw new Error("that gift is not waiting for review");
    const [g] = state.held.splice(i, 1);
    if (!approve) return `Gift refused: nothing was charged.`;
    const { pet, item } = findItem(state, g.petId, g.key);
    if (!isLive(pet) || item.status !== "open" || remaining(item) < g.amount) return `This item no longer needs RM${g.amount}, so the gift was not charged.`;
    const { reasons, ...gift } = g;
    credit(state, gift, item, Date.now());
    return `Gift accepted: RM${g.amount} for ${pet.name}.`;
  }
  throw new Error(`unknown review kind: ${kind}`);
}

export function totals(state) {
  const t = { raised: 0, tips: 0, gifts: state.gifts.length, items: 0, funded: 0, review: 0, done: 0, open: 0, pets: state.pets.filter(isLive).length, held: state.held.length };
  for (const g of state.gifts) { t.raised += g.amount; t.tips += g.tip; }
  for (const p of state.pets) if (isLive(p)) for (const i of p.items) { t.items++; t[i.status] = (t[i.status] || 0) + 1; }
  t.raised = Math.round(t.raised * 100) / 100; t.tips = Math.round(t.tips * 100) / 100;
  return t;
}

export { RULES };
