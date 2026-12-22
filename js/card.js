// Share images, 1080x1350 (4:5: Instagram, Facebook, WhatsApp status). Same look as the site: tomato and butter fields,
// Schibsted Grotesk names, Caveat notes, a receipt for the care items.

const W = 1080, H = 1350;
const C = { tomato: "#f2552c", butter: "#ffe7a3", butterDeep: "#e3c46f", ink: "#1a1414", muted: "#5c5250", line: "#d8cec6", dots: "#cfc5bd", white: "#ffffff" };
const DISPLAY = '"Schibsted Grotesk", "Arial Black", sans-serif', TEXT = "Inter, system-ui, sans-serif", HAND = "Caveat, cursive";

export function pronouns(gender) {
  return gender === "female" ? { subj: "she", obj: "her", pos: "her" } : gender === "male" ? { subj: "he", obj: "him", pos: "his" } : { subj: "they", obj: "them", pos: "their" };
}

export function ageText(months) {
  const m = Number(months);
  if (m < 12) return `${m} month${m === 1 ? "" : "s"}`;
  const y = Math.floor(m / 12);
  return `${y} year${y === 1 ? "" : "s"}`;
}

async function fontsReady() {
  if (!document.fonts) return;
  const wants = [`900 120px ${DISPLAY}`, `800 30px ${DISPLAY}`, `700 40px ${TEXT}`, `600 44px ${HAND}`];
  await Promise.race([Promise.all(wants.map((f) => document.fonts.load(f).catch(() => null))), new Promise((r) => setTimeout(r, 1500))]);
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("the photo could not be loaded"));
    img.src = src;
  });
}

function cover(ctx, img, x, y, w, h, fy = 0.4) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const s = Math.max(w / iw, h / ih), sw = w / s, sh = h / s;
  ctx.drawImage(img, (iw - sw) / 2, Math.max(0, Math.min(ih - sh, ih * fy - sh / 2)), sw, sh, x, y, w, h);
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function lines(ctx, text, maxWidth, maxLines) {
  const words = String(text || "").split(/\s+/).filter(Boolean), out = [];
  let line = "";
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxWidth && line) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  if (out.length > maxLines) { out.length = maxLines; out[maxLines - 1] = out[maxLines - 1].replace(/[\s,.;:]*\S*$/, "") + "…"; }
  return out;
}

function dotted(ctx, x1, x2, y) {
  ctx.fillStyle = C.dots;
  for (let x = x1; x < x2; x += 12) { ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill(); }
}

function pill(ctx, text, x, y, font, dotColor) {
  ctx.font = font;
  const w = ctx.measureText(text).width + (dotColor ? 92 : 56);
  ctx.fillStyle = C.white; rr(ctx, x, y, w, 70, 35); ctx.fill();
  let tx = x + 28;
  if (dotColor) { ctx.fillStyle = dotColor; ctx.beginPath(); ctx.arc(x + 40, y + 35, 9, 0, Math.PI * 2); ctx.fill(); tx = x + 64; }
  ctx.fillStyle = C.ink; ctx.textBaseline = "middle"; ctx.fillText(text, tx, y + 36); ctx.textBaseline = "alphabetic";
}

async function photoOrInitial(ctx, pet, x, y, w, h, src) {
  let img = null;
  try { img = await loadImage(src || pet.photo); } catch { img = null; }
  if (img) { cover(ctx, img, x, y, w, h, pet.focusY ?? 0.35); return; }
  ctx.fillStyle = C.butter; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = C.ink; ctx.font = `900 360px ${DISPLAY}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText((pet.name || "?").slice(0, 1).toUpperCase(), x + w / 2, y + h / 2 + 20);
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
}

export async function drawCareCard(canvas, pet, currency = "RM") {
  await fontsReady();
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = C.tomato; ctx.fillRect(0, 0, W, H);
  await photoOrInitial(ctx, pet, 0, 0, W, 700);
  if (pet.days) pill(ctx, `Day ${pet.days} waiting`, 48, 48, `700 30px ${TEXT}`, C.tomato);
  else if (pet.high ?? pet.risk >= 0.45) pill(ctx, "Likely to wait over 100 days", 48, 48, `700 30px ${TEXT}`, C.tomato);

  ctx.fillStyle = C.ink; ctx.font = `900 120px ${DISPLAY}`;
  const name = lines(ctx, pet.name, 560, 1)[0] || "";
  ctx.fillText(name, 56, 852);
  const note = pet.note || "";
  if (note) {
    ctx.font = `600 44px ${HAND}`; ctx.textAlign = "right";
    lines(ctx, note, 400, 2).forEach((l, i) => ctx.fillText(l, W - 56, 806 + i * 46));
    ctx.textAlign = "left";
  }
  const open = pet.items.filter((i) => i.status === "open").slice(0, 4);
  const shown = open.length ? open : pet.items.slice(0, 4);
  const boxH = 86 + shown.length * 62;
  ctx.fillStyle = C.white; rr(ctx, 56, 900, W - 112, boxH, 24); ctx.fill();
  ctx.fillStyle = C.muted; ctx.font = `600 28px ${TEXT}`;
  ctx.fillText(open.length ? `${pronouns(pet.profile.gender).subj[0].toUpperCase()}${pronouns(pet.profile.gender).subj.slice(1)} still need${pet.profile.gender === "group" ? "" : "s"}` : "All funded", 90, 952);
  shown.forEach((it, i) => {
    const y = 1012 + i * 62;
    ctx.fillStyle = C.ink; ctx.font = `700 40px ${TEXT}`;
    const label = `${it.label}${it.qty > 1 ? ` ×${it.qty}` : ""}`, price = `${currency}${Math.round(it.amount - (it.raised || 0)) || it.amount}`;
    const lw = ctx.measureText(label).width, pw = ctx.measureText(price).width;
    ctx.fillText(label, 90, y);
    ctx.textAlign = "right"; ctx.fillText(price, W - 90, y); ctx.textAlign = "left";
    dotted(ctx, 90 + lw + 18, W - 90 - pw - 18, y - 10);
  });
  const total = pet.items.reduce((t, i) => t + i.amount, 0), raised = pet.items.reduce((t, i) => t + (i.raised || 0), 0);
  ctx.fillStyle = C.ink; ctx.font = `700 34px ${TEXT}`; ctx.fillText(`${currency}${Math.round(raised)} of ${currency}${total} funded`, 56, H - 178);
  ctx.fillStyle = "rgba(26,20,20,.18)"; rr(ctx, 56, H - 150, W - 112, 22, 11); ctx.fill();
  if (raised > 0) { ctx.fillStyle = C.ink; rr(ctx, 56, H - 150, Math.max(22, (W - 112) * Math.min(1, raised / Math.max(1, total))), 22, 11); ctx.fill(); }
  ctx.fillStyle = C.ink; ctx.font = `600 30px ${TEXT}`; ctx.fillText("Pay for one thing. See the receipt.", 56, H - 56);
  ctx.font = `900 32px ${DISPLAY}`; ctx.textAlign = "right"; ctx.fillText("Care Cards", W - 56, H - 56); ctx.textAlign = "left";
  return canvas;
}

export async function drawUpdateCard(canvas, pet, item, donors = []) {
  await fontsReady();
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = C.butter; ctx.fillRect(0, 0, W, H);
  await photoOrInitial(ctx, pet, 0, 0, W, 760, null);   // the pet's photo: receipt photos stay private (they hold details and could be reused)
  if (donors.length) pill(ctx, `Update for ${donors.slice(0, 2).join(" and ")}`, 56, 56, `700 30px ${TEXT}`);

  ctx.save(); ctx.translate(800, 680); ctx.rotate((4 * Math.PI) / 180);
  ctx.fillStyle = C.ink; rr(ctx, -208, -128, 440, 290, 8); ctx.fill();
  ctx.fillStyle = C.white; rr(ctx, -220, -140, 440, 290, 8); ctx.fill();
  ctx.fillStyle = C.ink; ctx.font = `800 30px ${DISPLAY}`;
  ctx.fillText(lines(ctx, item.proof?.note || "Vet receipt", 380, 1)[0], -190, -92);
  ctx.fillStyle = C.line; ctx.fillRect(-190, -66, 380, 3);
  ctx.fillStyle = C.ink; ctx.font = `700 28px ${TEXT}`;
  const label = item.label, price = `RM${item.amount}`;
  ctx.fillText(label, -190, -18); ctx.textAlign = "right"; ctx.fillText(price, 190, -18); ctx.textAlign = "left";
  dotted(ctx, -190 + ctx.measureText(label).width + 14, 190 - ctx.measureText(price).width - 14, -28);
  ctx.rotate((-12 * Math.PI) / 180);
  ctx.strokeStyle = C.tomato; ctx.lineWidth = 5; rr(ctx, -200, 40, 330, 66, 12); ctx.stroke();
  ctx.fillStyle = C.tomato; ctx.font = `900 38px ${DISPLAY}`; ctx.fillText("Receipt checked", -184, 87);
  ctx.restore();

  const verbs = { sterilization: pet.profile.gender === "female" ? "got spayed" : pet.profile.gender === "male" ? "got neutered" : "got sterilized",
    vaccination: "got vaccinated", deworming: "got dewormed", health_check: "had a vet check", injury_care: "got treated" };
  ctx.fillStyle = C.ink; ctx.font = `900 108px ${DISPLAY}`;
  const title = lines(ctx, `${pet.name} ${verbs[item.key] || "got care"}.`, 600, 3);
  const left = pet.items.filter((i) => i.status !== "done").length;
  const sub = `Your gift did exactly what it said.${left ? ` ${left} thing${left === 1 ? "" : "s"} left on ${pronouns(pet.profile.gender).pos} card.` : ""}`;
  ctx.font = `500 32px ${TEXT}`;
  const subLines = lines(ctx, sub, 620, 3);
  const top = H - 56 - subLines.length * 42 - 24 - title.length * 100;
  ctx.font = `900 108px ${DISPLAY}`; title.forEach((l, i) => ctx.fillText(l, 56, top + 92 + i * 100));
  ctx.font = `500 32px ${TEXT}`; subLines.forEach((l, i) => ctx.fillText(l, 56, top + title.length * 100 + 24 + 32 + i * 42));
  ctx.font = `900 32px ${DISPLAY}`; ctx.textAlign = "right"; ctx.fillText("Care Cards", W - 56, H - 56); ctx.textAlign = "left";
  return canvas;
}
