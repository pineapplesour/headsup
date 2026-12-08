// HeadsUp logic: card encoding for share links, card text, custom visits, in-room session.
// Pure functions, no DOM, so they can be tested in Node.
import { VISITS, ACC, ACC_GROUPS, UI_LANG, SIGNALS, COPING, TITLES_TR, STEP_TR } from "./data.mjs";

export const LIMITS = { name: 40, note: 280, customTitle: 60, stepTitle: 60, stepText: 160, steps: 15 };
const ACC_IDS = ACC.map(a => a.id);

export function clean(s, max) {
  // control characters and bidi overrides (which could reorder what staff read) are removed
  return String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

// ---- durations -------------------------------------------------------------
export function fmtSec([a, b]) {
  const f = s => s < 60 ? `${s} sec` : `${Math.round(s / 60)} min`;
  if (a === 0 && b <= 30) return "a few seconds";
  if (a === b) return `about ${f(a)}`;
  if (a < 60 && b < 60) return `${a}-${b} sec`;
  if (a >= 60 && b >= 60) return `${Math.round(a / 60)}-${Math.round(b / 60)} min`;
  return `${f(a)} to ${f(b)}`;
}

// Same, in Spanish or Korean for the person's room screen.
export function fmtSecIn([a, b], lang = "en") {
  if (lang === "en") return fmtSec([a, b]);
  const U = lang === "ko" ? { s: "초", m: "분", few: "몇 초", about: x => `약 ${x}`, to: (x, y) => `${x}~${y}`, sep: "" } : { s: " s", m: " min", few: "unos segundos", about: x => `unos ${x}`, to: (x, y) => `de ${x} a ${y}`, sep: "" };
  const f = s => s < 60 ? `${s}${U.s}` : `${Math.round(s / 60)}${U.m}`;
  if (a === 0 && b <= 30) return U.few;
  if (a === b) return U.about(f(a));
  if (a < 60 && b < 60) return lang === "ko" ? `${a}~${b}초` : `${a}-${b} s`;
  if (a >= 60 && b >= 60) return lang === "ko" ? `${Math.round(a / 60)}~${Math.round(b / 60)}분` : `${Math.round(a / 60)}-${Math.round(b / 60)} min`;
  return U.to(f(a), f(b));
}

// ---- visits ------------------------------------------------------------------
export function getVisit(id, customs = []) {
  return VISITS.find(v => v.id === id) || customs.find(v => v.id === id) || null;
}

// A custom visit typed by a person, carer or clinician. Returns {visit, errors}.
export function makeCustomVisit(input) {
  const errors = [];
  const title = clean(input.title, LIMITS.customTitle);
  if (!title) errors.push("Give the visit a name.");
  const steps = (input.steps || []).map(s => ({
    t: clean(s.t, LIMITS.stepTitle), easy: clean(s.t, LIMITS.stepTitle),
    staff: clean(s.staff, LIMITS.stepText), see: clean(s.see, LIMITS.stepText),
    hear: clean(s.hear, LIMITS.stepText), feel: clean(s.feel, LIMITS.stepText),
    sec: normSec(s.min), cope: [],
  })).filter(s => s.t);
  if (!steps.length) errors.push("Add at least one step with a name.");
  if (steps.length > LIMITS.steps) errors.push(`Use ${LIMITS.steps} steps or fewer.`);
  const id = "my-" + (input.id ? String(input.id).replace(/[^a-z0-9-]/gi, "").slice(0, 24) : slug(title));
  return { visit: errors.length ? null : { id, icon: "📝", title, easy: title, where: "", custom: true, steps: steps.slice(0, LIMITS.steps), minutes: null }, errors };
}
function slug(s) { return (s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "visit").slice(0, 20) + "-" + Date.now().toString(36).slice(-4); }
function normSec(min) {
  const m = Number(String(min ?? "").replace(",", "."));
  if (!Number.isFinite(m) || m <= 0) return [0, 0];
  const s = Math.round(Math.min(m, 180) * 60);
  return [s, s];
}

// ---- care card -----------------------------------------------------------------
// state: {name, visit, acc:[ids], worries:[step idx], signal, note, lang}
export function normCard(st = {}) {
  const acc = [...new Set((st.acc || []).filter(id => ACC_IDS.includes(id)))];
  // opposite preferences cannot both be on: keep the one chosen last
  for (const a of ACC.filter(a => a.pair)) {
    if (acc.includes(a.id) && acc.includes(a.pair)) acc.splice(acc.indexOf(acc.indexOf(a.id) < acc.indexOf(a.pair) ? a.id : a.pair), 1);
  }
  // a visit the person wrote themselves travels as its title + the titles of the worrying steps
  const own = /^my-[a-z0-9-]{1,40}$/i.test(st.visit || "") && st.cv && clean(st.cv.t, LIMITS.customTitle);
  const visit = VISITS.some(v => v.id === st.visit) || own ? st.visit : "";
  const nSteps = visit && !own ? getVisit(visit).steps.length : 0;
  const worries = [...new Set((st.worries || []).map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < nSteps))].sort((a, b) => a - b);
  const cv = own ? { t: clean(st.cv.t, LIMITS.customTitle), w: (Array.isArray(st.cv.w) ? st.cv.w : []).map(x => clean(x, LIMITS.stepTitle)).filter(Boolean).slice(0, LIMITS.steps) } : null;
  return {
    name: clean(st.name, LIMITS.name), visit, acc, worries, cv,
    signal: SIGNALS[st.signal] ? st.signal : "hand",
    note: clean(st.note, LIMITS.note),
    lang: UI_LANG[st.lang] ? st.lang : "en",
  };
}

// Compact, versioned, URL-safe. Lives after "#" so browsers never send it to a server.
export function encodeCard(st) {
  const c = normCard(st);
  const o = [1, c.name, c.visit, c.acc.map(id => ACC_IDS.indexOf(id).toString(36)).join(""), c.worries.join("."), c.signal, c.note, c.lang];
  if (c.cv) o.push([c.cv.t, ...c.cv.w]);
  return b64url(new TextEncoder().encode(JSON.stringify(o)));
}
export function decodeCard(s) {
  try {
    const o = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(unb64url(String(s))));
    if (!Array.isArray(o) || o[0] !== 1) return null;
    const acc = String(o[3] || "").split("").map(ch => ACC_IDS[parseInt(ch, 36)]).filter(Boolean);
    return normCard({ name: o[1], visit: o[2], acc, worries: String(o[4] || "").split(".").filter(x => x !== ""), signal: o[5], note: o[6], lang: o[7], cv: Array.isArray(o[8]) ? { t: o[8][0], w: o[8].slice(1) } : null });
  } catch { return null; }
}
function b64url(bytes) {
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(s) {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length > 4000) throw new Error("bad");
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
// ACC_IDS index in base36 must stay one character
if (ACC_IDS.length > 36) throw new Error("too many accommodations for the share code");

// What the staff member reads, in their language.
export function cardText(st, lang = st.lang) {
  const c = normCard(st), L = UI_LANG[lang] || UI_LANG.en;
  const v = c.visit && !c.cv ? getVisit(c.visit) : null;
  const groups = ACC_GROUPS.map(g => ({ id: g.id, title: lang === "en" ? g.t : g[lang], items: ACC.filter(a => a.g === g.id && c.acc.includes(a.id)).map(a => a[lang]) })).filter(g => g.items.length);
  if (c.acc.includes("p_stop")) {
    const i = groups.find(g => g.id === "care").items.findIndex(t => t === ACC.find(a => a.id === "p_stop")[lang]);
    groups.find(g => g.id === "care").items[i] += ` ${L.signal} ${SIGNALS[c.signal][lang]}.`;
  }
  return {
    title: L.card, name: c.name, visit: c.cv ? c.cv.t : v ? trTitle(v, null, lang) : "", wants: L.wants, groups,
    worriedTitle: L.worried, worried: c.cv ? c.cv.w : v ? c.worries.map(i => trTitle(v, i, lang)) : [],
    noteTitle: L.note, note: c.note, footer: L.made, lang,
  };
}

// Visit/step title in the staff member's language (English if no translation).
export function trTitle(v, i, lang) {
  const k = { es: 0, ko: 1 }[lang], tr = TITLES_TR[v.id];
  if (k == null || !tr) return i == null ? v.title : v.steps[i].t;
  return i == null ? tr.v[k] : tr.s[i]?.[k] || v.steps[i].t;
}

// Plain text version (for copy / print fallback / screen readers).
export function cardPlain(st, lang) {
  const t = cardText(st, lang);
  const out = [`${t.title}${t.name ? " - " + t.name : ""}`];
  if (t.visit) out.push(t.visit);
  if (t.groups.length) out.push("", t.wants);
  for (const g of t.groups) { out.push(`${g.title}:`); g.items.forEach(x => out.push(`- ${x}`)); }
  if (t.worried.length) out.push("", t.worriedTitle, ...t.worried.map(x => `- ${x}`));
  if (t.note) out.push("", t.noteTitle, t.note);
  out.push("", t.footer);
  return out.join("\n");
}

// Coping ideas for the steps someone marked, turned into card suggestions.
export function suggestFromWorries(visitId, worries) {
  const v = getVisit(visitId); if (!v) return [];
  const ids = [];
  for (const i of worries) for (const c of v.steps[i]?.cope || []) { const a = COPING[c]?.acc; if (a && !ids.includes(a)) ids.push(a); }
  return ids;
}

// ---- in-room session -----------------------------------------------------------
// A small reducer. Events are kept only in memory on the device.
export function newSession(visit, now = 0) {
  return { visitId: visit.id, n: visit.steps.length, i: 0, paused: false, pausedBy: "", log: [{ at: now, type: "start", step: 0 }], startedAt: now, stepAt: now, done: false };
}
export function act(s, a, now = 0) {
  const s2 = { ...s, log: [...s.log] };
  const add = (type, extra = {}) => s2.log.push({ at: now, type, step: s2.i, ...extra });
  switch (a.type) {
    case "next":
      if (s.paused) return s; // nobody moves on while the person has asked to stop
      if (s.i < s.n - 1) { s2.i++; s2.stepAt = now; add("next"); } else if (!s.done) { s2.done = true; add("done"); }
      return s2;
    case "back":
      if (s.paused || s.i === 0) return s;
      s2.i--; s2.done = false; s2.stepAt = now; add("back"); return s2;
    case "stop": s2.paused = true; s2.pausedBy = "stop"; add("stop"); return s2;
    case "wait": s2.paused = true; s2.pausedBy = "wait"; add("wait"); return s2;
    case "resume": if (!s.paused) return s; s2.paused = false; s2.pausedBy = ""; add("resume"); return s2;
    case "pain": {
      const v = Number(a.value); if (!Number.isInteger(v) || v < 0 || v > 10) return s;
      add("pain", { value: v }); return s2;
    }
    case "say": add("say", { text: clean(a.text, 40) }); return s2;
    case "end": // staff end the visit early, e.g. the person cannot respond
      if (s.done) return s; s2.paused = false; s2.pausedBy = ""; s2.done = true; s2.ended = true; add("end"); return s2;
    default: return s;
  }
}

// A short summary the person can keep (never sent anywhere).
export function sessionSummary(s, visit) {
  const pains = s.log.filter(e => e.type === "pain");
  const stops = s.log.filter(e => e.type === "stop").length;
  const waits = s.log.filter(e => e.type === "wait").length;
  const mins = Math.max(0, Math.floor((s.log[s.log.length - 1].at - s.startedAt) / 60000));
  const worst = pains.reduce((m, e) => (e.value > (m?.value ?? -1) ? e : m), null);
  const lines = [`${visit.title}: ${s.ended ? `ended early by staff at step ${s.i + 1} of ${s.n}` : s.done ? "finished" : `stopped at step ${s.i + 1} of ${s.n}`} ${mins < 1 ? "in under a minute" : `after about ${mins} min`}.`];
  lines.push(stops ? `You asked to stop ${stops} time${stops > 1 ? "s" : ""}.` : "You did not need to stop.");
  if (waits) lines.push(`You asked for a moment ${waits} time${waits > 1 ? "s" : ""}.`);
  if (worst) lines.push(`Highest pain: ${worst.value} out of 10, at "${visit.steps[worst.step].t}".`);
  return lines;
}

// Step title + feeling in the person's language (falls back to English).
export function stepIn(v, i, lang, easy = true) {
  const s = v.steps[i], tr = STEP_TR[v.id]?.[lang]?.[i];
  return tr ? { title: tr[0], feel: tr[1], lang } : { title: easy ? s.easy : s.t, feel: s.feel, lang: "en" };
}

// Route parts from the URL hash; a broken %-escape must not crash the page.
export function safeDecode(x) { try { return decodeURIComponent(x); } catch { return x; } }
