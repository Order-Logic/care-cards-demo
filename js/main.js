// Care Cards app: one story up front, the pets waiting, the gift-to-receipt loop, and the rescuer's card maker.
import { RiskModel } from "./risk.js";
import { toFeatures, careItems, goal, whatIf, validateProfile, TOP_BREEDS, DEFAULT_BREED } from "./features.js";
import { loadState, saveState, resetState, addPet, fund, addProof, totals, remaining, findItem, MIN_GIFT, isLive, reviewQueue, decide } from "./store.js";
import { RULES, MEASURED, priceFlags, receiptDue, dHash } from "./safeguards.js";
import { drawCareCard, drawUpdateCard, ageText, pronouns } from "./card.js";
import { inputsFor, estimate } from "./fundraising.js";
import { loadPicker, loadImageEl } from "./photo.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const rm = (v) => `RM${Math.round(Number(v) * 100) / 100}`;
const VIEWS = { make: "view-make", impact: "view-impact" };
const motion = () => !matchMedia("(prefers-reduced-motion: reduce)").matches;
let model, costs, frConfig, state, demoPets = [], show = "all";
const fr = { case: "mid", users: 1000, overrides: { low: {}, mid: {}, high: {} } };
const CASES = { low: "Low", mid: "Middle", high: "High" };
const listHTML = (xs) => `<ul>${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
const shortDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
let jumpTo = null;
function deviceId() {   // a random id for this browser, so gift limits can count per browser; nothing personal
  try {
    let id = localStorage.getItem("care-cards-device");
    if (!id) { id = `dev_${crypto.getRandomValues(new Uint32Array(2)).join("")}`; localStorage.setItem("care-cards-device", id); }
    return id;
  } catch { return "dev_unsaved"; }
}
const draft = { photo: "img/comot.jpg", photos: [], chosen: -1, manual: false, overrides: {}, care: { vaccinated: "no", dewormed: "no", sterilized: "no" } };

async function loadJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`could not load ${url} (${r.status})`);
  return r.json();
}

// ---------- data ----------
function prepareDemo(pets) {
  return pets.map((d) => {
    const items = careItems(d.profile, costs).map((it) => {
      const p = d.progress?.[it.key] || {};
      const raised = Math.min(it.amount, Number(p.raised) || 0);
      const status = p.status === "done" ? "done" : raised >= it.amount ? "funded" : "open";
      return { ...it, raised: status === "done" ? it.amount : raised, status, proof: status === "done" ? { note: p.proof || "Vet receipt", image: null, at: "2027-01-12T10:00:00Z" } : null };
    });
    return { ...d, items, risk: model.predict(toFeatures(d.profile, model)), createdAt: "2026-12-01T00:00:00Z" };
  });
}

function persist() {
  if (!saveState(localStorage, state)) toast("This browser would not save the demo (storage full or blocked).");
}

function toast(msg) {
  console.warn(msg);
  const el = $("#form-errors"); if (el) el.textContent = msg;
}

// ---------- routing ----------
function route() {
  const id = (location.hash || "#give").slice(1);
  const view = VIEWS[id] || "view-give";
  $$(".view").forEach((v) => { v.hidden = v.id !== view; });
  $$(".top nav a").forEach((a) => { if (a.getAttribute("href") === `#${id}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  if (view === "view-give") { renderHero(); renderPets(); if (!VIEWS[id] && id !== "give") document.getElementById(id)?.scrollIntoView(); else scrollTo(0, 0); }
  if (view === "view-make") { scrollTo(0, 0); renderCareSegs(); updateDraft(); }
  if (view === "view-impact") { scrollTo(0, 0); renderImpact(); if (jumpTo) { document.getElementById(jumpTo)?.scrollIntoView(); jumpTo = null; } }
  observe();
}

// ---------- motion ----------
let io;
function countUp(el) {
  const target = Number(el.dataset.count), pre = el.dataset.prefix || "", suf = el.dataset.suffix || "";
  if (!Number.isFinite(target)) return;
  if (!motion()) { el.textContent = `${pre}${target}${suf}`; return; }
  const t0 = performance.now(), dur = 1400;
  const step = (now) => {
    const t = Math.min(1, (now - t0) / dur), v = Math.round(target * (1 - (1 - t) ** 3));
    el.textContent = `${pre}${v}${suf}`;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function observe() {
  if (!("IntersectionObserver" in window)) { $$(".anim, .watch, .pet").forEach((e) => e.classList.add("in")); return; }
  io ??= new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add("in");
      if (e.target.dataset.count) countUp(e.target);
      $$("[data-count]", e.target).forEach(countUp);
      io.unobserve(e.target);
    }
  }, { threshold: 0.15 });
  $$(".anim:not(.in), .watch:not(.in), .pet:not(.in), .daychip b[data-count]").forEach((e) => io.observe(e));
}

// ---------- hero: one pet's story ----------
function featured() {
  return state.pets.find((p) => p.featured && p.items.some((i) => i.status === "open")) || [...state.pets].filter((p) => p.items.some((i) => i.status === "open")).sort((a, b) => b.risk - a.risk)[0];
}
function renderHero() {
  const p = featured(); if (!p) return;
  const pr = pronouns(p.profile.gender);
  const need = p.items.reduce((s, i) => s + remaining(i), 0);
  const ask = p.items.find((i) => i.status === "open" && i.key === "vaccination") || p.items.find((i) => i.status === "open");
  $("#hero-found").textContent = p.found || `${p.profile.species === "dog" ? "Dog" : "Cat"}, ${ageText(p.profile.ageMonths)}, ${p.place || "Malaysia"}`;
  $("#hero-title").textContent = p.days ? `${p.name} has waited ${p.days} days for someone to choose ${pr.obj}.` : `${p.name} is waiting for someone to choose ${pr.obj}.`;
  $("#hero-story").textContent = `${p.story || p.note || ""} Before an adopter says yes ${pr.subj} still need${p.profile.gender === "group" ? "" : "s"} ${rm(need)} of care. You can pay for one part of it tonight.`.trim();
  const btn = $("#hero-give");
  btn.textContent = `Pay for ${pr.pos} ${ask.label.toLowerCase()} · ${rm(Math.min(remaining(ask), 50))}`;
  btn.onclick = () => openGive(p.id, ask.key, Math.min(remaining(ask), 50));
  if (p.photo) { $("#hero-img").src = p.photo; $("#hero-img").alt = p.alt || p.name; }
  const days = $("#hero-days"); days.dataset.count = p.days || 0; days.textContent = `Day ${p.days || 0}`;
}

// ---------- pets ----------
function itemHTML(pet, it) {
  const pct = Math.min(100, Math.round((100 * it.raised) / Math.max(1, it.amount)));
  const label = `${esc(it.label)}${it.qty > 1 ? ` ×${it.qty}` : ""}`;
  const due = it.fundedAt ? receiptDue(it.fundedAt) : null;
  const state = it.status === "open" ? `${rm(it.raised)} of ${rm(it.amount)}` : it.status === "funded" ? (due ? (due < new Date().toISOString().slice(0, 10) ? `Receipt overdue since ${shortDate(due)}: donors are told` : `Funded · receipt due ${shortDate(due)}`) : "Funded, waiting for the receipt")
    : it.status === "review" ? "Receipt in, a person is checking it" : "Done";
  const action = it.status === "open" ? `<button class="pill tomato" type="button" data-give="${esc(pet.id)}|${esc(it.key)}">Give ${rm(Math.min(remaining(it), 50))}</button>`
    : it.status === "funded" ? `<button class="pill outline" type="button" data-proof="${esc(pet.id)}|${esc(it.key)}">Add receipt</button>`
    : it.status === "review" ? ""
    : `<button class="pill outline" type="button" data-update="${esc(pet.id)}|${esc(it.key)}"><span aria-hidden="true">✓</span> Receipt in</button>`;
  return `<div class="item ${it.status === "done" ? "done" : ""}"><div class="line"><span>${label}</span><i></i><b>${rm(it.amount)}</b></div>
    <div class="bar"><span style="width:${pct}%"></span></div><div class="state"><span>${state}</span>${action}</div></div>`;
}
function petHTML(p) {
  const photo = p.photo ? `<img src="${esc(p.photo)}" alt="${esc(p.alt || p.name)}" loading="lazy" style="object-position:${esc(p.focus || "50% 40%")}">` : `<div class="initial" aria-hidden="true">${esc(p.name.slice(0, 1))}</div>`;
  const badge = p.days ? `Day ${p.days}` : "New card";
  const meta = `${p.profile.species === "dog" ? "Dog" : "Cat"} · ${ageText(p.profile.ageMonths)}${p.place ? ` · ${esc(p.place)}` : ""}`;
  return `<article class="pet">
    <div class="ph">${photo}<span class="badge"><span class="dot ${model.isHigh(p.risk) ? "" : "calm"}"></span>${badge}${model.isHigh(p.risk) ? " · likely to wait long" : ""}</span></div>
    <div class="body"><div class="title"><h3>${esc(p.name)}</h3><span class="small muted">${meta}</span></div>
      ${p.note ? `<div class="note">${esc(p.note)}</div>` : ""}
      <div class="items">${p.items.map((it) => itemHTML(p, it)).join("")}</div></div></article>`;
}
function renderPets() {
  const pets = state.pets.filter((p) => isLive(p) && (show === "all" || p.profile.species === show)).sort((a, b) => b.risk - a.risk);
  $("#pets-grid").innerHTML = pets.map(petHTML).join("") || '<p class="muted">No pets match.</p>';
  $$(".seg[aria-label='Show'] button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.show === show)));
  observe();
}

// ---------- giving ----------
let giving = null;
function openGive(petId, key, suggest) {
  const { pet, item } = findItem(state, petId, key);
  giving = { petId, key, opened: performance.now(), done: false };
  $("#give-confirm").textContent = "Give"; $("#give-website").value = ""; $("#give-form button[value=cancel]").hidden = false; $("#give-errors").className = "errors";
  $("#give-title").textContent = `${item.label} for ${pet.name}`;
  $("#give-sub").textContent = `${rm(remaining(item))} still needed. ${item.why}`;
  const img = $("#give-img"); img.hidden = !pet.photo; if (pet.photo) { img.src = pet.photo; img.alt = pet.alt || pet.name; }
  const a = $("#give-amount"); a.max = remaining(item); a.min = Math.min(MIN_GIFT, remaining(item)); a.value = suggest ?? remaining(item);
  $("#give-tip").value = costs.tip.default_percent; $("#tip-out").textContent = `${costs.tip.default_percent}%`;
  $("#give-errors").textContent = "";
  $("#give-dialog").showModal();
}
function confirmGive(ev) {
  if (ev.submitter?.value !== "ok" || giving?.done) return;
  try {
    const meta = { device: deviceId(), formSeconds: (performance.now() - giving.opened) / 1000, honeypot: $("#give-website").value };
    const { gift, pet, item, held, reasons } = fund(state, giving.petId, giving.key, $("#give-amount").value, $("#give-tip").value, $("#give-name").value.trim() || "Anonymous", meta);
    persist(); renderPets(); renderHero();
    if (held) {
      ev.preventDefault(); giving.done = true; $("#give-confirm").textContent = "Close"; $("#give-form button[value=cancel]").hidden = true;
      const box = $("#give-errors"); box.className = "notice";
      box.innerHTML = `Your gift is on hold for a quick check, because ${esc(reasons.join("; "))}. Nothing is charged until it clears. In the live service you would confirm it's you and it goes straight through.`;
      console.info(`gift ${gift.id} held: ${reasons.join("; ")}`);
      return;
    }
    console.info(`simulated gift ${gift.id}: ${rm(gift.amount)} for ${pet.name} (${item.label}), tip ${rm(gift.tip)}`);
  } catch (e) { ev.preventDefault(); $("#give-errors").textContent = e.message; }
}
let proving = null;
function openProof(petId, key) {
  const { pet, item } = findItem(state, petId, key);
  proving = { petId, key, done: false };
  $("#proof-title").textContent = `${item.label} for ${pet.name}: add the receipt`;
  $("#proof-image").value = ""; $("#proof-clinic").value = ""; $("#proof-amount").value = item.amount;
  $("#proof-date").value = new Date().toISOString().slice(0, 10); $("#proof-date").max = $("#proof-date").value;
  $("#proof-errors").textContent = ""; $("#proof-errors").className = "errors"; $("#proof-confirm").textContent = "Send the receipt"; $("#proof-form button[value=cancel]").hidden = false;
  $("#proof-dialog").showModal();
}
async function confirmProof(ev) {
  if (ev.submitter?.value !== "ok") return;
  if (proving?.done) return;   // "Close" after a receipt went to review
  ev.preventDefault();
  try {
    const file = $("#proof-image").files[0];
    if (!file) throw new Error("add a photo of the receipt");
    const image = await readImage(file, 900);
    const hash = dHash(await loadImageEl(image));
    const { pet, item, check } = addProof(state, proving.petId, proving.key, { clinic: $("#proof-clinic").value, amount: $("#proof-amount").value, date: $("#proof-date").value, hash, image });
    persist(); renderPets();
    if (check.status !== "ok") {
      proving.done = true; $("#proof-confirm").textContent = "Close"; $("#proof-form button[value=cancel]").hidden = true;
      const box = $("#proof-errors"); box.className = "notice";
      box.innerHTML = `Thanks. A person will look at this receipt before the money is released, because:${listHTML(check.reasons)}`;
      console.info(`receipt for ${pet.name} (${item.label}) sent to review`);
      return;
    }
    $("#proof-dialog").close();
    await showUpdate(proving.petId, proving.key);
  } catch (e) { $("#proof-errors").textContent = e.message; }
}
async function showUpdate(petId, key) {
  const { pet, item } = findItem(state, petId, key);
  const donors = [...new Set(state.gifts.filter((g) => g.petId === petId && g.key === key && g.donor !== "Anonymous").map((g) => g.donor))];
  $("#update-dialog").showModal();
  await drawUpdateCard($("#update-canvas"), pet, item, donors).catch((e) => console.error(e));
}

// ---------- make a card ----------
function renderBreeds(species, selected) {
  const sel = $("#f-breed"), keep = selected ?? Number(sel.value);
  const list = TOP_BREEDS.filter(([, sp]) => sp === species);
  const valid = list.some(([id]) => id === keep) || keep === 0;
  const pick = valid ? keep : DEFAULT_BREED[species];
  sel.innerHTML = list.map(([id, , name]) => `<option value="${id}"${id === pick ? " selected" : ""}>${esc(name)}</option>`).join("") +
    `<option value="0"${pick === 0 ? " selected" : ""}>Another breed</option>`;
}
function renderCareSegs() {
  $$(".care").forEach((row) => {
    const field = row.dataset.field, seg = $(".seg", row);
    seg.innerHTML = [["yes", "Yes"], ["no", "No"], ["unsure", "Not sure"]].map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${draft.care[field] === v}">${l}</button>`).join("");
  });
}
function readForm() {
  const f = new FormData($("#pet-form")), n = (k) => Number(f.get(k));
  return {
    name: String(f.get("name") || "").trim(),
    profile: {
      species: f.get("species"), gender: f.get("gender"), ageMonths: n("ageMonths"), size: n("size"), fur: n("fur"), health: n("health"),
      quantity: n("quantity"), fee: n("fee"), photos: n("photos"), videos: n("videos"), breed: n("breed"),
      photoScore: draft.photoScore ?? null, photoAppeal: draft.photoAppeal ?? null,
      klSelangor: f.get("klSelangor") === "1", rescuerListings: n("rescuerListings"), ...draft.care, description: String(f.get("description") || ""),
    },
  };
}
function readImage(file, max) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) { reject(new Error("please choose an image file")); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("the image could not be read"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("the image could not be opened"));
      img.onload = () => {   // downscaled so the demo state fits in local storage
        const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
let drawTimer = 0;
function updateDraft() {
  const { name, profile } = readForm();
  const errors = validateProfile(profile);
  if (!name) errors.unshift("give your pet a name");
  $("#form-errors").textContent = errors.join("; ");
  $("#publish").disabled = errors.length > 0;
  if (errors.length) return;
  const pr = pronouns(profile.gender);
  const risk = model.predict(toFeatures(profile, model)), pct = model.percentile(risk);
  $("#risk-label").textContent = `Chance ${name} is still waiting after 100 days`;
  $("#risk-num").textContent = `${Math.round(risk * 100)}%`;
  $("#risk-note").textContent = `${pct !== null ? `Higher than ${pct}% of listings.` : ""} ${model.isHigh(risk) ? `Donors see ${pr.obj} first.` : ""}`.trim();
  $("#risk-bar").style.width = `${Math.round(risk * 100)}%`;
  const ideas = whatIf(model, profile).slice(0, 3);
  $("#tips").innerHTML = ideas.length ? ideas.map((i) => `<div class="tip"><span>${esc(i.label)}</span><span class="bar"><span style="width:${Math.round(i.risk * 100)}%"></span></span><b>${Math.round(i.risk * 100)}%</b></div>`).join("")
    : '<p class="small muted">Nothing simple left to change: this listing already looks like the quickly adopted ones.</p>';
  let items;
  try { items = careItems(profile, costs, draft.overrides); } catch (e) { $("#form-errors").textContent = e.message; return; }
  $("#receipt-title").textContent = `${name}'s care receipt`;
  $("#items").innerHTML = items.length ? items.map((it) => `<div class="ritem"><span>${esc(it.label)}${it.qty > 1 ? ` ×${it.qty}` : ""}</span><i></i>
      <label>RM<input type="number" min="0" max="5000" data-price="${it.key}" value="${it.unit}" aria-label="${esc(it.label)} price per unit"></label></div>`).join("")
    : `<p class="muted">Nothing missing. Care Cards is for pets that still need care.</p>`;
  $("#goal").textContent = rm(goal(items));
  $("#publish").disabled = items.length === 0;
  const flags = priceFlags(items, costs, profile.species), pf = $("#price-flags");
  pf.hidden = !flags.length;
  if (flags.length) pf.innerHTML = `${esc(name)}'s card will wait for a quick check before donors see it. Keep your vet's quote ready:${listHTML(flags.map((f) => f.reason))}`;
  Object.assign(draft, { name, profile, items, risk });
  clearTimeout(drawTimer);
  drawTimer = setTimeout(() => {
    const pet = { name, profile, risk, high: model.isHigh(risk), photo: draft.photo, note: firstSentence(profile.description), items: items.map((i) => ({ ...i, raised: 0, status: "open" })) };
    drawCareCard($("#card-canvas"), pet).catch((e) => console.error(e));
  }, 120);
}
// ---------- photo picker ----------
async function onPhotos(files) {
  const imgs = files.filter((f) => f.type.startsWith("image/")).slice(0, 8);
  if (!imgs.length) return;
  try { draft.photos = (await Promise.all(imgs.map((f) => readImage(f, 1080)))).map((src) => ({ src, score: null })); }
  catch (e) { toast(e.message); return; }
  draft.chosen = 0; draft.manual = false;
  const count = $("#f-photos");   // the risk model counts listing photos, so the upload updates that field
  if (Number(count.value) < draft.photos.length) count.value = draft.photos.length;
  $("#pick-note").textContent = draft.photos.length > 1 ? "Checking your photos…" : "Checking your photo…";
  showPicks();
  let picker;
  try { picker = await loadPicker(); }
  catch (e) { console.error(e); $("#pick-note").textContent = "The photo picker could not run in this browser, so your first photo is used. Pick another below if you prefer."; return; }
  for (const p of draft.photos) {
    try {
      const features = await picker.embed(await loadImageEl(p.src));
      p.score = picker.appeal(features); p.pct = picker.percentile(p.score);
      p.riskScore = model.photoScore(features);   // the risk model's own photo input
    } catch (e) { console.error(e); p.score = null; p.riskScore = null; }
  }
  if (!draft.manual) {
    let best = 0;
    draft.photos.forEach((p, i) => { if ((p.score ?? -1) > (draft.photos[best].score ?? -1)) best = i; });
    draft.chosen = best;
  }
  showPicks();
}
function showPicks() {
  const list = draft.photos, box = $("#picks");
  box.hidden = list.length < 2;
  const scored = list.filter((p) => p.score !== null);
  const bestScore = scored.length ? Math.max(...scored.map((p) => p.score)) : null;
  box.innerHTML = list.map((p, i) => `<button type="button" data-pick="${i}" aria-pressed="${i === draft.chosen}">
      ${p.score !== null && p.score === bestScore && scored.length > 1 ? '<b class="best">Best</b>' : ""}<img src="${p.src}" alt="Photo ${i + 1}">
      <span>${p.score === null ? "…" : `Appeal ${Math.round(p.score)}`}</span></button>`).join("");
  const cur = list[draft.chosen];
  if (!cur) return;
  draft.photo = cur.src; $("#f-photo-preview").src = cur.src;
  draft.photoScore = cur.score === null ? null : cur.riskScore; draft.photoAppeal = cur.score;   // the card's photo is the listing's first photo
  const name = readForm().name || "your pet";
  if (cur.score !== null) {
    $("#pick-title").textContent = list.length > 1 && cur.score === bestScore ? `Best of ${list.length}: likely to draw more attention than ${cur.pct}% of photos` : `Likely to draw more attention than ${cur.pct}% of photos`;
    $("#pick-note").textContent = `Scored by a model trained on 9,912 PetFinder.my photos. It ranks photos better than chance (right on 63% of pairs), not perfectly, so trust your eye too.`;
  } else if (list.length) {
    $("#pick-title").textContent = `This is the photo on ${name}'s card`;
  }
  updateDraft();
}

function firstSentence(text) {
  const s = String(text).split(/(?<=[.!?])\s+/).find((x) => x.length > 8) || "";
  return s.length > 60 ? "" : s;
}
function publish() {
  try {
    const pet = addPet(state, { name: draft.name, profile: draft.profile, items: draft.items, risk: draft.risk, photo: draft.photo, note: firstSentence(draft.profile.description), costs });
    persist(); show = "all";
    console.info(`published ${pet.id} (${pet.status})`);
    if (pet.status === "review") { reviewNote = `${pet.name}'s card is waiting for a check before donors see it.`; jumpTo = "review"; location.hash = "#impact"; return; }
    location.hash = "#pets";
  } catch (e) { toast(e.message); }
}
function download(canvas, name) {
  canvas.toBlob((blob) => {
    if (!blob) { toast("the image could not be created"); return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, "image/png");
}

// ---------- safeguards on the Impact page ----------
let reviewNote = "";
function renderRules() {
  const R = RULES;
  const rules = [
    ["Money waits for the receipt", `Gifts are held per care item and released only when the vet's receipt is checked, to the clinic or a verified rescuer. No receipt within ${R.receiptDays} days, and donors are told and the money goes to the same care for another pet.`],
    ["A card can't ask for more than the care costs", `Each card's goal is the sum of its items, and gifts stop when an item is paid for. Prices over ${R.priceReviewRatio} times the low-cost clinic list wait for a person to see the vet's quote.`],
    ["New rescuers start small", `Up to ${R.openCards.new} open cards until one of their receipts has been checked, then up to ${R.openCards.trusted}.`],
    ["Receipts are checked, and kept private", `The amount must be within ${Math.round(100 * R.receiptTolerance)}% of what donors gave, dated after they gave, and not a photo already used. Receipt photos are never shown publicly, so they can't be copied.`],
    ["Reused receipts are caught by their fingerprint", `An image fingerprint caught ${(100 * MEASURED.caughtResaved).toFixed(1)}% of re-saved copies of a receipt photo, with ${MEASURED.falseMatches || "no"} false matches across ${MEASURED.pairs.toLocaleString("en-US")} pairs of different receipts (a test on ${MEASURED.receipts} synthetic receipts). Crops and new photos of the same paper are left to the next rule.`],
    ["A person looks at every receipt", "The checks tell the reviewer what to look at; the running costs already budget 2 to 4 minutes a receipt."],
    ["Bots and stolen cards are slowed down", `Gifts sent within ${R.minFormSeconds} seconds of opening the form, more than ${R.velocity.maxGifts} from one browser in ${R.velocity.minutes} minutes, or ${R.cardTesting.gifts} small gifts in ${R.cardTesting.minutes} minutes are held, not charged. A hidden field catches simple bots.`],
  ];
  $("#rules").innerHTML = rules.map(([b, t]) => `<li><b>${esc(b)}</b><span>${esc(t)}</span></li>`).join("");
}
function renderQueue() {
  const q = reviewQueue(state), note = $("#review-note");
  note.hidden = !reviewNote; note.textContent = reviewNote;
  const kinds = { card: "New card", receipt: "Receipt", gift: "Held gift" };
  $("#queue").innerHTML = q.length ? q.map((x) => `<article class="qitem"><div><span class="kind">${kinds[x.kind]}</span><h3>${esc(x.title)}</h3></div>
      <div class="row"><button class="pill outline" type="button" data-decide="${x.kind}|${esc(x.id)}|0">Refuse</button><button class="pill dark" type="button" data-decide="${x.kind}|${esc(x.id)}|1">Approve</button></div>
      ${listHTML(x.reasons)}</article>`).join("")
    : '<p class="muted">Nothing is waiting. Try pricing a spay at RM400 on the rescuer page, or giving three times in a row.</p>';
}
function onDecide(b) {
  const [kind, ...rest] = b.dataset.decide.split("|"), approve = rest.pop() === "1", id = rest.join("|");
  try { reviewNote = decide(state, kind, id, approve); persist(); }
  catch (e) { reviewNote = e.message; }
  renderImpact(); renderPets();
}

// ---------- impact ----------
function renderImpact() {
  renderRules(); renderQueue();
  const t = totals(state);
  $("#tiles").innerHTML = [[rm(t.raised), "given to care items (simulated)"], [rm(t.tips), "in tips that keep Care Cards running"], [t.gifts, "gifts"],
    [t.done, "items done, receipt checked"], [t.funded, "funded, waiting for a receipt"], [t.open, "items still open"]]
    .map(([b, s]) => `<div class="tile"><b>${b}</b><span>${s}</span></div>`).join("");
  renderMoney();
  const v = model.validation || {};
  $("#model-card").innerHTML = `<p class="lede">The score is the estimated chance that a listing is still waiting after 100 days. A gradient-boosted tree model learned it from 14,993 PetFinder.my listings, from what a rescuer enters in the form plus three scores: one for the description, and two for the first photo (how it looks next to photos of past listings, and the photo picker's appeal score). It runs entirely in your browser.</p>
    <ul><li>Checked on rescuers it had never seen (${esc(v.validation || "grouped cross-validation")}): ROC AUC ${esc(v.auc ?? "?")}, against 0.643 for age alone and 0.754 for the first version, which had no description or photo scores. The gain held on a second, differently shuffled split (0.743 to 0.774).</li>
    <li>It is weaker for first-time rescuers (AUC 0.74) and for pets aged 6 months to 3 years (about 0.73).</li>
    <li>It shows patterns, not causes. "Listings like this waited less when…" doesn't promise a shorter wait, and a photo that looks like those of quickly adopted pets lowers the score without making the pet any more adoptable by itself.</li>
    <li>Spayed and neutered pets waited longer in the data, even at the same age, so Care Cards funds spaying for welfare, not as a way to speed adoption.</li></ul>
    <h3>The photo picker</h3>
    <p>It predicts PetFinder.my's photo appeal score (Pawpularity, 0 to 100, from page views) with MobileNetV2 image features and a linear model trained on 9,912 photos, all inside your browser. In 5-fold validation its error is 18.7 points against 20.6 for always guessing the average; it orders 63% of photo pairs correctly and picks the best of four photos 46% of the time, against 25% by chance. It rarely predicts very high scores, and it was tested across different pets, while the app compares photos of one pet.</p>`;
}

// ---------- fundraising estimate ----------
const money = (x) => `RM${Math.round(x).toLocaleString("en-US")}`;
const tenth = (x) => (Math.round(x * 10) / 10).toLocaleString("en-US");
function frResults() {
  return Object.fromEntries(Object.keys(CASES).map((c) => [c, estimate(inputsFor(frConfig, c, fr.overrides[c]), fr.users)]));
}
function renderMoney() {
  if (!frConfig) return;
  let res;
  try { res = frResults(); } catch (e) { $("#fr-title").textContent = "The estimate could not be computed"; console.error(e); return; }
  const v = inputsFor(frConfig, fr.case, fr.overrides[fr.case]), r = res[fr.case];
  $$("#fr-case button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.case === fr.case)));
  $("#fr-donor").value = (v.donor_rate * 100).toFixed(1); $("#fr-donor-out").textContent = `${tenth(v.donor_rate * 100)}%`;
  $("#fr-gift").value = v.avg_gift; $("#fr-gift-out").textContent = money(v.avg_gift);
  $("#fr-tip").value = Math.round(v.tip_share * 100); $("#fr-tip-out").textContent = `${Math.round(v.tip_share * 100)}%`;
  const who = `${fr.users.toLocaleString("en-US")} visitor${fr.users === 1 ? "" : "s"} a month`;
  $("#fr-title").textContent = r.tipsCoverCost
    ? `At ${who}, Care Cards could raise ${money(r.toCare)} for pet care, and tips would cover its running cost.`
    : `At ${who}, Care Cards could raise ${money(r.toCare)} for pet care; tips would fall ${money(-r.margin)} short of its running cost.`;
  $("#fr-tiles").innerHTML = [[money(r.toCare), "raised for pet care"], [tenth(r.petsCovered), "pets whose missing care is covered"],
    [money(r.cost), `running cost, ${(100 * r.costShare).toFixed(1)}% of gifts`], [`${r.margin >= 0 ? "+" : "−"}${money(Math.abs(r.margin))}`, "tips minus running cost"]]
    .map(([b, t]) => `<div class="tile"><b>${b}</b><span>${t}</span></div>`).join("");
  const max = Math.max(...Object.values(res).map((x) => x.toCare), 1);
  $("#fr-bars").innerHTML = Object.entries(res).map(([c, x]) => `<div class="hbar ${c === fr.case ? "on" : ""}" tabindex="0" data-bar="${c}">
      <span class="name">${CASES[c]}</span><span class="track"><span class="fill" style="width:${(78 * x.toCare) / max}%"></span><span class="val">${money(x.toCare)}</span></span></div>`).join("");
  const rows = [["Donors", (x) => tenth(x.donors)], ["Gifts", (x) => tenth(x.gifts)], ["Raised for pet care", (x) => money(x.toCare), true],
    ["Care items paid for", (x) => tenth(x.items)], ["Pets whose missing care is covered", (x) => tenth(x.petsCovered)], ["Tips to PetFinder.my", (x) => money(x.tips)],
    ["Payment fees", (x) => money(x.fees)], ["Receipt checks", (x) => money(x.checks)], ["Hosting", (x) => money(x.hosting)],
    ["Running cost", (x) => money(x.cost), true], ["Tips minus running cost", (x) => `${x.margin >= 0 ? "+" : "−"}${money(Math.abs(x.margin))}`, true]];
  $("#fr-table").innerHTML = `<thead><tr><th scope="col">Per month</th>${Object.values(CASES).map((n) => `<th scope="col">${n}</th>`).join("")}</tr></thead><tbody>` +
    rows.map(([label, f, key]) => `<tr class="${key ? "key" : ""}"><td data-l="">${label}</td>${Object.entries(res).map(([c, x]) => `<td data-l="${CASES[c]}">${f(x)}</td>`).join("")}</tr>`).join("") + "</tbody>";
  $("#fr-sources").innerHTML = "Sources: " + frConfig.sources.map((s) => `<a href="${esc(s.url)}" rel="noopener" target="_blank">${esc(s.name)}</a>`).join(" · ") +
    `. Inputs and their basis: <code>app/config/fundraising.json</code>. Hosting stays free up to about ${Math.round(r.freeUsers).toLocaleString("en-US")} visitors a month.`;
}
function barTip(ev) {
  const bar = ev.target.closest?.(".hbar"), box = $("#fr-tip-box");
  if (!bar) { box.hidden = true; return; }
  const x = frResults()[bar.dataset.bar], fig = $(".fr-chart").getBoundingClientRect(), b = bar.getBoundingClientRect();
  box.innerHTML = `<b>${CASES[bar.dataset.bar]} case</b><br>${tenth(x.donors)} donors, ${tenth(x.gifts)} gifts<br>${money(x.toCare)} for care · ${money(x.tips)} in tips<br>Running cost ${money(x.cost)}`;
  box.hidden = false;
  box.style.left = `${Math.min(fig.width - 220, Math.max(0, (ev.clientX ?? b.left + 120) - fig.left + 12))}px`;
  box.style.top = `${b.bottom - fig.top + 6}px`;
}
function frInput(ev) {   // each control changes only its own input, so untouched inputs keep their exact sourced value
  const o = fr.overrides[fr.case], v = Number(ev.target.value);
  if (!Number.isFinite(v)) return;
  if (ev.target.id === "fr-donor") o.donor_rate = v / 100;
  else if (ev.target.id === "fr-gift") o.avg_gift = v;
  else if (ev.target.id === "fr-tip") o.tip_share = v / 100;
  else if (ev.target.id === "fr-users") { if (v < 1) return; fr.users = Math.round(v); }
  renderMoney();
}

// ---------- start ----------
async function start() {
  try {
    [model, costs, frConfig] = await Promise.all([RiskModel.load("model/risk_model.json"), loadJSON("config/care_costs.json"), loadJSON("config/fundraising.json")]);
    demoPets = (await loadJSON("data/demo_pets.json")).pets;
    state = loadState(localStorage, prepareDemo(demoPets));
    const comot = demoPets.find((d) => d.id === "demo_comot");   // the form starts as Comot's card, with her photo
    if (comot) { draft.photoScore = comot.profile.photoScore ?? null; draft.photoAppeal = comot.profile.photoAppeal ?? null; renderBreeds("cat", comot.profile.breed); }
    else renderBreeds("cat", DEFAULT_BREED.cat);
  } catch (e) {
    $("main").innerHTML = `<section class="band"><div class="wrap"><h2>Care Cards could not start</h2><p class="lede">${esc(e.message)}</p></div></section>`;
    console.error(e);
    return;
  }
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    try {
      if (b.dataset.give) { const [p, k] = b.dataset.give.split("|"); const { item } = findItem(state, p, k); openGive(p, k, Math.min(remaining(item), 50)); }
      else if (b.dataset.proof) openProof(...b.dataset.proof.split("|"));
      else if (b.dataset.update) showUpdate(...b.dataset.update.split("|"));
      else if (b.dataset.show) { show = b.dataset.show; renderPets(); }
      else if (b.dataset.case) { fr.case = b.dataset.case; renderMoney(); }
      else if (b.dataset.decide) onDecide(b);
      else if (b.dataset.v) { const field = b.closest(".care").dataset.field; draft.care[field] = b.dataset.v; renderCareSegs(); updateDraft(); }
    } catch (e) { console.error(e); }
  });
  $("#give-tip").addEventListener("input", (e) => { $("#tip-out").textContent = `${e.target.value}%`; });
  $("#give-form").addEventListener("submit", confirmGive);
  $("#proof-form").addEventListener("submit", confirmProof);
  $("#close-update").addEventListener("click", () => $("#update-dialog").close());
  $("#download-update").addEventListener("click", () => download($("#update-canvas"), "care-card-update.png"));
  $("#pet-form").addEventListener("input", (ev) => {
    if (ev.target.name === "photo") return;
    if (ev.target.name === "species") renderBreeds(ev.target.value);
    updateDraft();
  });
  $("#f-photo").addEventListener("change", (ev) => onPhotos([...ev.target.files]));
  $("#picks").addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-pick]"); if (!b) return;
    draft.chosen = Number(b.dataset.pick); draft.manual = true; showPicks();
  });
  $("#items").addEventListener("input", (ev) => {
    const k = ev.target.dataset.price; if (!k) return;
    const v = Number(ev.target.value);
    if (Number.isFinite(v) && v >= 0) { draft.overrides[k] = v; clearTimeout(draft.t); draft.t = setTimeout(updateDraft, 300); }
  });
  $("#publish").addEventListener("click", publish);
  $("#download-card").addEventListener("click", () => download($("#card-canvas"), "care-card.png"));
  $("#reset").addEventListener("click", () => { resetState(localStorage); state = loadState(localStorage, prepareDemo(demoPets)); reviewNote = ""; renderImpact(); });
  ["#fr-donor", "#fr-gift", "#fr-tip", "#fr-users"].forEach((id) => $(id).addEventListener("input", frInput));
  $("#fr-bars").addEventListener("pointermove", barTip); $("#fr-bars").addEventListener("pointerleave", () => { $("#fr-tip-box").hidden = true; });
  $("#fr-bars").addEventListener("focusin", barTip); $("#fr-bars").addEventListener("focusout", () => { $("#fr-tip-box").hidden = true; });
  addEventListener("hashchange", route);
  route();
}

start();
