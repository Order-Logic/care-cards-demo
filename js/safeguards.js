// Abuse safeguards: plain rules, each with a reason a person can read. Pure functions except dHash, which needs a canvas.
// In the demo they run in the browser; in production the same checks run on the server, where nobody can skip them.
// Nothing here blocks an honest user outright: a flagged card, gift or receipt waits for a person (see reviewQueue in store.js).

export const RULES = {
  priceReviewRatio: 2,          // an item priced over twice the low-cost clinic list waits for a person to see the vet's quote
  receiptTolerance: 0.25,       // the amount on the receipt must be within 25% of the funded amount
  receiptDays: 60,              // a funded item expects its receipt within 60 days; after that donors are told and the money is moved
  hashSize: 24,                 // receipt fingerprint: 24x24 difference hash, 576 bits
  hashEps: 2,                   // fingerprint bits ignore brightness differences under 2 gray levels (blank paper)
  sameImageBits: 14,            // fingerprints differing in 14 bits or fewer are the same image (reports/receipt_check.md)
  minFormSeconds: 1.5,          // a gift sent faster than this after the form opened is held: people take longer
  velocity: { minutes: 10, maxGifts: 5 },           // more gifts than this from one browser in 10 minutes are held
  cardTesting: { minutes: 2, gifts: 3, small: 10 },  // 3 gifts of RM10 or less from one browser within 2 minutes: stolen-card testing
  openCards: { new: 3, trusted: 10 },               // open cards per rescuer, until and after their first checked receipt
};

// What analysis/receipt_check_eval.py measured for these settings (synthetic receipts); tests keep it equal to the report.
export const MEASURED = { receipts: 400, pairs: 79800, falseMatches: 0, caughtResaved: 0.995 };

const MINUTE = 60 * 1000;
const rm = (v) => `RM${Math.round(Number(v) * 100) / 100}`;

// Items priced well above the clinic list. Not refused: the rescuer may have a real quote, and a person checks it.
export function priceFlags(items, costs, species, rules = RULES) {
  return items.flatMap((it) => {
    const list = costs.items[it.key]?.[species];
    if (!Number.isFinite(list) || list <= 0) return [];
    const ratio = it.unit / list;
    return ratio > rules.priceReviewRatio
      ? [{ key: it.key, label: it.label, unit: it.unit, list, ratio, reason: `${it.label} at ${rm(it.unit)} is ${ratio.toFixed(1)} times the low-cost clinic price (${rm(list)})` }]
      : [];
  });
}

// How many cards a rescuer may have open: few until one of their receipts has been checked.
export function openCardLimit(openCards, hasCheckedReceipt, rules = RULES) {
  const limit = hasCheckedReceipt ? rules.openCards.trusted : rules.openCards.new;
  return { allowed: openCards < limit, limit };
}

// gift: { amount, device, at (ms), formSeconds, honeypot }; recent: earlier gifts and held gifts, each { device, amount, at (ms) }
export function checkGift(gift, recent, rules = RULES) {
  if (gift.honeypot) return { status: "blocked", reasons: ["a hidden field that only bots fill in was filled in"] };
  const reasons = [];
  if (!(Number(gift.formSeconds) >= rules.minFormSeconds)) reasons.push(`it was sent within ${rules.minFormSeconds} seconds of opening the form`);
  const mine = recent.filter((g) => g.device && g.device === gift.device);
  const within = (minutes) => mine.filter((g) => gift.at - g.at >= 0 && gift.at - g.at <= minutes * MINUTE);
  if (within(rules.velocity.minutes).length + 1 > rules.velocity.maxGifts) {
    reasons.push(`more than ${rules.velocity.maxGifts} gifts from this browser within ${rules.velocity.minutes} minutes`);
  }
  const small = (g) => Number(g.amount) <= rules.cardTesting.small;
  if (small(gift) && within(rules.cardTesting.minutes).filter(small).length + 1 >= rules.cardTesting.gifts) {
    reasons.push(`${rules.cardTesting.gifts} gifts of ${rm(rules.cardTesting.small)} or less within ${rules.cardTesting.minutes} minutes, the pattern of someone testing stolen cards`);
  }
  return { status: reasons.length ? "held" : "ok", reasons };
}

// Bits that differ between two hex fingerprints of the same length (Infinity if they cannot be compared).
export function hamming(a, b) {
  const hex = /^(?:[0-9a-f]{2})+$/i;
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || !hex.test(a) || !hex.test(b)) return Infinity;
  let d = 0;
  for (let i = 0; i < a.length; i += 2) {
    let x = parseInt(a.slice(i, i + 2), 16) ^ parseInt(b.slice(i, i + 2), 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

const clinicKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// receipt: { clinic, amount, date (YYYY-MM-DD), hash }; item: the funded item { label, amount };
// others: receipts already in, each { clinic, amount, date, hash, label }; fundedOn and today: YYYY-MM-DD or null
export function checkReceipt(receipt, item, others, { fundedOn = null, today = null } = {}, rules = RULES) {
  const reasons = [];
  if (!clinicKey(receipt.clinic)) reasons.push("no clinic name");
  const amount = Number(receipt.amount);
  if (!Number.isFinite(amount) || amount <= 0) reasons.push("no amount from the receipt");
  else if (amount > item.amount * (1 + rules.receiptTolerance)) reasons.push(`the receipt says ${rm(amount)}, more than the ${rm(item.amount)} donors gave`);
  else if (amount < item.amount * (1 - rules.receiptTolerance)) reasons.push(`the receipt says ${rm(amount)}, well under the ${rm(item.amount)} donors gave`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(receipt.date || ""))) reasons.push("no date from the receipt");
  else {
    if (today && receipt.date > today) reasons.push("the receipt is dated in the future");
    if (fundedOn && receipt.date < fundedOn) reasons.push("the receipt is dated before donors paid for the item");
  }
  if (!receipt.hash) reasons.push("no photo of the receipt");
  for (const o of others) {
    if (receipt.hash && o.hash && hamming(o.hash, receipt.hash) <= rules.sameImageBits) { reasons.push(`the same photo was already the receipt for ${o.label}`); break; }
    if (clinicKey(o.clinic) && clinicKey(o.clinic) === clinicKey(receipt.clinic) && Number(o.amount) === amount && o.date === receipt.date) {
      reasons.push(`another receipt has the same clinic, amount and date (${o.label})`); break;
    }
  }
  return { status: reasons.length ? "review" : "ok", reasons };
}

// The date by which a funded item's receipt is expected (YYYY-MM-DD).
export function receiptDue(fundedAt, rules = RULES) {
  const t = Date.parse(fundedAt);
  if (!Number.isFinite(t)) return null;
  return new Date(t + rules.receiptDays * 24 * 60 * MINUTE).toISOString().slice(0, 10);
}

// Difference hash of an image as hex. gray = 0.299 R + 0.587 G + 0.114 B; pixel (x, y) belongs to cell
// (floor(x (n+1) / W), floor(y n / H)); bit = left cell brighter than its right neighbour by more than eps gray levels.
// The same algorithm as analysis/receipt_check_eval.py, which chose the size, eps and threshold. Exact cell averages (not a
// browser resize) and the eps margin keep bits on blank paper from flipping between browsers. Needs a canvas.
export function dHash(img, n = RULES.hashSize, eps = RULES.hashEps) {
  let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  if (!w || !h) throw new Error("the receipt photo has no size");
  if (!Number.isInteger(n) || n < 8 || n % 8) throw new Error("the fingerprint size must be a multiple of 8");
  const s = Math.min(1, 1600 / Math.max(w, h));   // bounds the work for very large photos; uploads are already 900 px
  w = Math.max(n + 1, Math.round(w * s)); h = Math.max(n, Math.round(h * s));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data, cols = n + 1;
  const sums = new Float64Array(n * cols), counts = new Float64Array(n * cols);
  const colOf = new Int32Array(w);
  for (let x = 0; x < w; x++) colOf[x] = Math.floor((x * cols) / w);
  for (let y = 0; y < h; y++) {
    const base = Math.floor((y * n) / h) * cols;
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      const cell = base + colOf[x];
      sums[cell] += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      counts[cell]++;
    }
  }
  const g = (x, y) => sums[y * cols + x] / counts[y * cols + x];
  let hex = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x += 8) {
      let byte = 0;
      for (let b = 0; b < 8; b++) byte = (byte << 1) | (g(x + b, y) > g(x + b + 1, y) + eps ? 1 : 0);
      hex += byte.toString(16).padStart(2, "0");
    }
  }
  return hex;
}
