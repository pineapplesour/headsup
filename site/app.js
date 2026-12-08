// HeadsUp UI. Everything runs in the browser. Nothing typed here is sent anywhere.
import { VISITS, ACC, ACC_GROUPS, COPING, UI_LANG, SIGNALS, PAIN_WORDS, OVERLAY_TR, ROOM_TR } from "./data.mjs";
import { trTitle, stepIn, safeDecode, fmtSecIn, fmtSec, getVisit, makeCustomVisit, normCard, encodeCard, decodeCard, cardText, cardPlain, suggestFromWorries, newSession, act, sessionSummary, LIMITS } from "./engine.mjs";
import qrcode from "./vendor/qrcode.mjs";

// ---------- tiny DOM helper (text only: user text never becomes HTML) ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
const $ = s => document.querySelector(s);
// append that skips null/false, like h() does (a bare null would show up as the text "null")
function put(el, ...kids) { for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c))); }
const main = $("#main");
function say(msg) { const l = $("#live"); l.textContent = ""; setTimeout(() => (l.textContent = msg), 30); }
function toast(msg) { const t = h("div", { class: "toast", role: "status" }, msg); document.body.append(t); setTimeout(() => t.remove(), 2600); }

// ---------- storage (this device only) ----------
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem("headsup." + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("headsup." + k, JSON.stringify(v)); } catch {} },
  clear() { for (const k of ["card", "custom", "prefs", "worries"]) localStorage.removeItem("headsup." + k); },
};
let prefs = Object.assign({ plang: "en", size: "1", easy: false, calm: false, dark: matchMedia("(prefers-color-scheme: dark)").matches, still: false }, store.get("prefs", {}));
function applyPrefs() {
  const r = document.documentElement;
  r.style.setProperty("--scale", prefs.size);
  r.classList.toggle("calm", !!prefs.calm); r.classList.toggle("dark", !!prefs.dark); r.classList.toggle("still", !!prefs.still);
  document.body.classList.toggle("easy", !!prefs.easy);
}
applyPrefs();
const customs = () => store.get("custom", []);
const allVisits = () => [...VISITS, ...customs()];

// ---------- settings dialog ----------
const dlg = $("#settings");
$("#btn-settings").addEventListener("click", () => {
  const f = dlg.querySelector("form");
  f.size.value = prefs.size; f.plang.value = prefs.plang || "en"; for (const k of ["easy", "calm", "dark", "still"]) f[k].checked = !!prefs[k];
  dlg.showModal();
});
dlg.addEventListener("change", e => {
  const f = dlg.querySelector("form");
  prefs = { plang: f.plang.value, size: f.size.value, easy: f.easy.checked, calm: f.calm.checked, dark: f.dark.checked, still: f.still.checked };
  store.set("prefs", prefs); applyPrefs();
  if (e.target.name === "easy" || e.target.name === "plang") render();
});

// ---------- speech (optional, built into the browser) ----------
const canSpeak = "speechSynthesis" in window;
function speak(text, lang = "en-US") { if (!canSpeak) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 0.9; u.lang = lang; speechSynthesis.speak(u); }
function stepWords(s) { return `${prefs.easy ? s.easy : s.t}. ${s.staff} You will feel: ${s.feel}`; }

// ---------- router ----------
const routes = { "": home, visit, room, card, show, make, about };
let cleanup = null;
function render() {
  if (cleanup) { cleanup(); cleanup = null; }
  if (canSpeak) speechSynthesis.cancel();
  document.querySelectorAll(".toast").forEach(t => t.remove());
  const [path, ...rest] = location.hash.replace(/^#\/?/, "").split("/");
  const view = routes[path] || home;
  main.replaceChildren();
  const title = view(...rest.map(safeDecode));
  document.title = (title ? title + " - " : "") + "HeadsUp";
  for (const a of document.querySelectorAll("[data-nav]")) a.toggleAttribute("aria-current", false);
  const nav = { "": "home", visit: "home", room: "home", make: "home", card: "card", about: "about" }[path];
  if (nav) document.querySelector(`[data-nav="${nav}"]`)?.setAttribute("aria-current", "page");
}
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); main.focus({ preventScroll: true }); });
render();

// ---------- home ----------
function home() {
  put(main,
    h("section", { class: "hero" },
      h("div", { class: "eyebrow" }, "For anyone who finds medical visits hard"),
      h("h1", {}, "Know every step before it happens."),
      h("p", {}, "Pick a test. See what you will see, hear and feel at each step, and for how long. Make a card that tells staff what helps you. In the room, press STOP whenever you need a pause.")),
    h("h2", { id: "pick" }, "Choose a visit"),
    h("ul", { class: "grid", "aria-labelledby": "pick" },
      allVisits().map(v => h("li", {}, h("a", { class: "visit", href: `#/visit/${v.id}` },
        h("span", { class: "ic", "aria-hidden": "true" }, v.icon),
        h("span", {}, h("b", {}, v.title), h("span", { class: "sub" }, v.easy !== v.title ? v.easy : `${v.steps.length} steps you wrote`),
          h("span", { class: "meta" }, v.minutes ? `${v.steps.length} steps · usually ${v.minutes[0]}-${v.minutes[1]} min` : "Your own visit"))))),
      h("li", {}, h("a", { class: "visit", href: "#/make" },
        h("span", { class: "ic", "aria-hidden": "true" }, "➕"),
        h("span", {}, h("b", {}, "Something else"), h("span", { class: "sub" }, "Write the steps of any visit yourself, or with a carer or nurse"))))),
    h("div", { class: "how" },
      howCard(1, "Preview", "Every step in plain words: what the staff do, what you see, hear and feel, and how long it lasts. Mark the steps that worry you."),
      howCard(2, "Care card", "Turn what helps you into a short card in English, Spanish or Korean. Show it, print it, or share a QR code. It is never uploaded."),
      howCard(3, "In the room", "One step at a time on the screen, with what comes next. STOP, wait, pain 0-10, yes and no buttons for when talking is hard.")),
    h("p", { class: "muted small" }, "HeadsUp does not give medical advice. Every clinic does things a little differently, so staff may change the order or skip a step. You can always ask."));
  return "";
}
function howCard(n, t, d) { return h("div", { class: "card" }, h("div", { class: "n", "aria-hidden": "true" }, n), h("h3", {}, t), h("p", { class: "muted" }, d)); }

// ---------- visit preview ----------
function visit(id) {
  const v = getVisit(id, customs());
  if (!v) return notFound();
  const worries = new Set(store.get("worries", {})[id] || []);
  const saveW = () => { const all = store.get("worries", {}); all[id] = [...worries]; store.set("worries", all); };
  const list = h("ol", { class: "steps" });
  const pl = prefs.plang || "en", R = ROOM_TR[pl] || ROOM_TR.en;
  v.steps.forEach((s, i) => {
    const li = h("li", { class: "step" + (worries.has(i) ? " worry" : ""), "aria-labelledby": `s${i}` });
    const cb = h("input", { type: "checkbox", checked: worries.has(i) || null, onchange: () => {
      cb.checked ? worries.add(i) : worries.delete(i); li.classList.toggle("worry", cb.checked); saveW();
      tip.hidden = !worries.size; say(cb.checked ? `Marked step ${i + 1} as worrying.` : `Unmarked step ${i + 1}.`);
    } });
    const cope = s.cope.map(c => COPING[c]).filter(Boolean);
    const tr = stepIn(v, i, pl, prefs.easy);
    put(li, 
      h("div", { class: "no" }, `Step ${i + 1} of ${v.steps.length}`),
      h("h2", { id: `s${i}`, lang: tr.lang }, tr.title),
      tr.lang !== "en" ? [h("p", { class: "trfeel", lang: tr.lang }, h("strong", {}, R.feel + " "), tr.feel), h("p", { class: "small muted", lang: "en" }, `English: ${s.t}`)] : null,
      s.staff ? (prefs.easy ? h("details", { class: "more" }, h("summary", {}, "What the staff do"), h("p", { class: "staff" }, s.staff)) : h("p", { class: "staff" }, s.staff)) : null,
      h("div", { class: "sense" },
        s.see ? h("div", {}, h("b", {}, "You see"), s.see) : null,
        s.hear ? h("div", {}, h("b", {}, "You hear"), s.hear) : null,
        s.feel ? h("div", {}, h("b", {}, "You feel"), s.feel) : null),
      s.sec[1] ? h("span", { class: "time" }, h("span", { "aria-hidden": "true" }, "⏱"), h("span", {}, fmtSec(s.sec))) : null,
      cope.length ? h("ul", { class: "cope", "aria-label": "Things that can help" }, cope.map(c => h("li", {}, c.t))) : null,
      h("div", { class: "row noprint" },
        h("label", { class: "chk" }, cb, "This step worries me"),
        canSpeak ? h("button", { class: "ghost", type: "button", onclick: () => tr.lang === "en" ? speak(stepWords(s)) : speak(`${tr.title}. ${R.feel} ${tr.feel}`, R.voice) }, "🔊 Read aloud") : null));
    list.append(li);
  });
  const tip = h("p", { class: "tip", hidden: !worries.size || null }, "You marked steps that worry you. Your care card can suggest what to ask for at those steps.");
  put(main, h("div", { class: "wrap" },
    h("a", { href: "#/" }, "‹ All visits"),
    h("div", { class: "vhead" }, h("span", { class: "ic", "aria-hidden": "true" }, v.icon),
      h("div", {}, h("h1", {}, v.title), h("p", { class: "muted", style: null }, [v.where, v.minutes ? `usually ${v.minutes[0]}-${v.minutes[1]} minutes in total` : `${v.steps.length} steps`].filter(Boolean).join(" · ")))),
    h("p", { class: "muted" }, "Read it now, then again just before you go. Tick any step that worries you."),
    h("p", { class: "small" }, h("a", { href: `#/room/${v.id}` }, "Already in the room? Go straight to the step-by-step screen ›")),
    list, tip,
    v.custom ? h("div", { class: "row noprint" }, h("a", { class: "btn plain", href: `#/make/${v.id}` }, "Edit these steps"),
      h("button", { class: "btn plain", type: "button", onclick: () => { if (confirm(`Delete "${v.title}" from this device?`)) { store.set("custom", customs().filter(c => c.id !== v.id)); location.hash = "#/"; } } }, "Delete")) : null),
    h("div", { class: "wrap actions" }, h("div", { class: "row" },
      h("a", { class: "btn soft", href: `#/card/${v.id}` }, "Make my card"),
      h("a", { class: "btn primary", href: `#/room/${v.id}` }, "Use in the room"))));
  return v.title;
}

// ---------- care card builder ----------
function card(visitId) {
  let st = normCard(Object.assign({}, store.get("card", {})));
  // a visit the person wrote travels as its title + worrying step titles (cv)
  const pickVisit = id => {
    st.visit = id; st.worries = store.get("worries", {})[id] || []; st.cv = null;
    const own = customs().find(c => c.id === id);
    if (own) st.cv = { t: own.title, w: st.worries.map(i => own.steps[i]?.t).filter(Boolean) };
  };
  if (visitId && getVisit(visitId, customs())) pickVisit(visitId);
  let lang = st.lang;
  const save = () => { st = normCard(st); store.set("card", st); draw(); };
  const sug = () => new Set(st.visit ? suggestFromWorries(st.visit, st.worries) : []);

  const name = h("input", { type: "text", id: "c-name", maxlength: LIMITS.name, value: st.name, autocomplete: "given-name", oninput: e => { st.name = e.target.value; save(); } });
  const visitSel = h("select", { id: "c-visit", onchange: e => { pickVisit(e.target.value); save(); drawOpts(); } },
    h("option", { value: "" }, "No particular visit"), allVisits().map(v => h("option", { value: v.id, selected: st.visit === v.id || null }, v.title)));
  const signal = h("select", { id: "c-signal", onchange: e => { st.signal = e.target.value; save(); } },
    Object.entries(SIGNALS).map(([k, v]) => h("option", { value: k, selected: st.signal === k || null }, v.en[0].toUpperCase() + v.en.slice(1))));
  const note = h("textarea", { id: "c-note", maxlength: LIMITS.note, oninput: e => { st.note = e.target.value; save(); counter.textContent = `${e.target.value.length}/${LIMITS.note}`; } });
  note.value = st.note;
  const counter = h("small", { "aria-live": "off" }, `${st.note.length}/${LIMITS.note}`);
  const opts = h("div", { class: "groups" });
  function drawOpts() {
    const s = sug();
    opts.replaceChildren(...ACC_GROUPS.map(g => h("fieldset", {}, h("legend", {}, g.t),
      ACC.filter(a => a.g === g.id).map(a => {
        const cb = h("input", { type: "checkbox", value: a.id, checked: st.acc.includes(a.id) || null, onchange: () => {
          st.acc = st.acc.filter(x => x !== a.id); if (cb.checked) st.acc.push(a.id);
          if (cb.checked && a.pair && st.acc.includes(a.pair)) { st.acc = st.acc.filter(x => x !== a.pair); say(`Turned off "${ACC.find(x => x.id === a.pair).me}" because it is the opposite.`); }
          save(); drawOpts(); opts.querySelector(`input[value="${a.id}"]`)?.focus();
        } });
        const suggested = s.has(a.id) && !st.acc.includes(a.id);
        return h("label", { class: "opt" + (suggested ? " sug" : "") }, cb, h("span", {}, a.me), suggested ? h("span", { class: "sugtag" }, "Suggested for your steps") : null);
      }))));
  }
  drawOpts();

  const preview = h("div", {});
  const langs = h("div", { class: "langs", role: "group", "aria-label": "Card language for staff" });
  const shareBox = h("div", { class: "card noprint" });
  function draw() {
    langs.replaceChildren(...Object.entries(UI_LANG).map(([k, L]) => h("button", { type: "button", "aria-pressed": String(k === lang), lang: k, onclick: () => { lang = k; st.lang = k; save(); } }, L.name)));
    preview.replaceChildren(renderCard(st, lang));
    const empty = !st.acc.length && !st.note;
    const url = `${location.origin}${location.pathname}#/show/${encodeCard({ ...st, lang })}`;
    shareBox.replaceChildren(
      h("h2", {}, "Share with staff"),
      empty ? h("p", { class: "muted" }, "Tick at least one thing that helps you, and the share link and QR code will appear here.") :
        h("div", { class: "share" }, qrCanvas(url),
          h("div", {},
            h("p", {}, "Staff scan this, or you send them the link. The card is inside the link itself, after the # sign, so it is never sent to our server. If you send the link through a chat or email app, that app can see it, so showing the QR code in person is the most private way."),
            h("div", { class: "row" },
              h("button", { class: "btn soft", type: "button", onclick: async () => { try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { prompt("Copy this link:", url); } } }, "Copy link"),
              navigator.share ? h("button", { class: "btn soft", type: "button", onclick: () => navigator.share({ title: "My care card", url }).catch(() => {}) }, "Send…") : null,
              h("button", { class: "btn plain", type: "button", onclick: () => window.print() }, "Print")))));
  }
  draw();

  put(main,
    h("h1", {}, "My care card"),
    h("p", { class: "muted" }, "A short card that tells staff what helps you. You choose every line. It is saved only on this device."),
    h("div", { class: "cols" },
      h("div", { class: "noprint" },
        h("div", { class: "card" },
          h("label", { class: "field", for: "c-name" }, h("span", {}, "First name ", h("small", {}, "Optional. You can leave it blank.")), name),
          h("label", { class: "field", for: "c-visit" }, h("span", {}, "Visit ", h("small", {}, "Steps you marked as worrying will be on the card.")), visitSel)),
        h("div", { class: "card" }, h("h2", {}, "What helps me"), opts),
        h("div", { class: "card" },
          h("label", { class: "field", for: "c-signal" }, h("span", {}, "My stop signal"), signal),
          h("label", { class: "field", for: "c-note" }, h("span", {}, "Anything else, in my own words ", h("small", {}, "Optional. Shown to staff as you wrote it.")), note, counter))),
      h("div", { class: "sticky" }, h("div", { class: "noprint" }, h("h2", {}, "What staff will see"), langs), preview, h("div", { style: null }, shareBox))));
  return "My care card";
}

function renderCard(st, lang) {
  const t = cardText(st, lang);
  const empty = !t.groups.length && !t.note && !t.worried.length;
  return h("article", { class: "carecard", lang, "aria-label": t.title },
    h("div", { class: "ch" }, h("h2", {}, t.title), h("span", { class: "muted" }, [t.name, t.visit].filter(Boolean).join(" · "))),
    empty ? h("p", { class: "muted" }, (UI_LANG[lang] || UI_LANG.en).empty) : null,
    t.groups.length ? h("p", {}, h("strong", {}, t.wants)) : null,
    t.groups.map(g => [h("h3", {}, g.title), h("ul", {}, g.items.map(x => h("li", {}, x)))]),
    t.worried.length ? [h("h3", {}, t.worriedTitle), h("ul", {}, t.worried.map(x => h("li", {}, x)))] : null,
    t.note ? [h("h3", {}, t.noteTitle), h("p", { lang: "" }, t.note)] : null,
    h("p", { class: "foot" }, t.footer));
}

function qrCanvas(text) {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 4, c = h("canvas", { width: n + m * 2, height: n + m * 2, role: "img", "aria-label": "QR code of the share link" });
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.fillStyle = "#000";
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) x.fillRect(k + m, r + m, 1, 1);
  return h("div", { class: "qr" }, c);
}

// ---------- staff view of a shared card ----------
function show(code) {
  const st = decodeCard(code || "");
  if (!st) {
    put(main, h("div", { class: "wrap" }, h("h1", {}, "This card link is broken"), h("p", {}, "Part of the link may be missing. Ask the person to share it again, or to show you their screen."), h("a", { class: "btn primary", href: "#/" }, "Open HeadsUp")));
    return "Card";
  }
  let lang = st.lang;
  const box = h("div", {});
  const langs = h("div", { class: "langs", role: "group", "aria-label": "Language" });
  const draw = () => {
    langs.replaceChildren(...Object.entries(UI_LANG).map(([k, L]) => h("button", { type: "button", lang: k, "aria-pressed": String(k === lang), onclick: () => { lang = k; draw(); } }, L.name)));
    box.replaceChildren(renderCard(st, lang));
    if (v) box.append(h("p", { class: "small muted", lang }, `${UI_LANG[lang].prepared} ${trTitle(v, null, lang)}. `, h("a", { href: `#/visit/${v.id}` }, UI_LANG[lang].seeSteps)));
  };
  const v = st.visit && !st.cv ? getVisit(st.visit) : null;
  draw();
  put(main, h("div", { class: "wrap" },
    h("h1", {}, "A care card was shared with you"),
    h("div", { class: "banner" }, "It lists what helps this person during care. It opened from the link itself: HeadsUp does not save it, though like any link it stays in this browser's history."),
    langs, box,
    h("div", { class: "row noprint" }, h("button", { class: "btn plain", type: "button", onclick: () => window.print() }, "Print"),
      h("button", { class: "btn soft", type: "button", onclick: async () => { try { await navigator.clipboard.writeText(cardPlain(st, lang)); toast("Copied as text"); } catch {} } }, "Copy as text"))));
  return "Care card";
}

// ---------- in the room ----------
function room(id) {
  const v = getVisit(id, customs());
  if (!v) return notFound();
  let s = newSession(v, Date.now());
  const staffLang = store.get("card", {}).lang || "en";
  const pl = prefs.plang || "en", R = ROOM_TR[pl] || ROOM_TR.en;
  const both = (mine, en) => pl === "en" ? mine : `${mine} · ${en}`; // the person's word + English for staff
  let overlay = null;
  const root = h("div", { class: "room" });
  const dock = h("div", { class: "dock roomdock", role: "group", "aria-label": "My buttons" });
  main.append(root, dock);
  const tick = setInterval(() => updateBar(), 1000);
  const onKey = e => {
    if (e.target.closest("input,textarea,select,dialog")) return;
    if (e.key !== "Escape") return;
    e.preventDefault();
    if (overlay?.classList.contains("say")) { closeOverlay(); focusStop(); }   // Esc closes an answer screen
    else if (!s.paused && !s.done) doAct({ type: "stop" });                     // otherwise Esc = STOP
  };
  document.addEventListener("keydown", onKey);
  const outside = () => [...document.body.children].filter(el => el !== overlay && el.id !== "live");
  const closeOverlay = () => { overlay?.remove(); overlay = null; outside().forEach(el => (el.inert = false)); };
  const focusStop = () => dock.querySelector(".stopbtn")?.focus();
  cleanup = () => { clearInterval(tick); document.removeEventListener("keydown", onKey); closeOverlay(); dock.remove(); };

  function doAct(a) {
    const prev = s; s = act(s, a, Date.now());
    if (s === prev) return;
    draw();
    if (a.type === "next" || a.type === "back") { const t = stepIn(v, s.i, pl, prefs.easy); say(s.done ? "All steps done." : `${R.now} ${s.i + 1} ${R.of} ${s.n}: ${t.title}. ${t.feel}`); }
    if (a.type === "stop") { showOverlay("stop"); say("Stopped. Staff have been asked to pause."); }
    if (a.type === "wait") { showOverlay("wait"); say("Waiting. Staff have been asked to pause."); }
    if (a.type === "resume") { closeOverlay(); say("Going on."); focusStop(); }
    if (a.type === "end") { closeOverlay(); root.querySelector("#done-h")?.focus(); }
    if (a.type === "pain") showOverlay("say", `${a.value} / 10`, both(R.pain.replace(" 0-10", ""), "Pain") + (PAIN_WORDS[a.value] ? ` · ${PAIN_WORDS[a.value]}` : ""));
    if (a.type === "say") showOverlay("say", a.big, a.small);
  }
  function showOverlay(kind, big, small) {
    closeOverlay();
    const btn = kind === "say"
      ? h("button", { class: "btn", type: "button", onclick: () => { closeOverlay(); focusStop(); } }, "OK")
      : h("button", { class: "btn", type: "button", onclick: () => doAct({ type: "resume" }) }, both(R.ready, "I'm ready to go on"));
    const msg = kind === "say" ? null : OVERLAY_TR.en[kind];
    overlay = h("div", { class: "overlay " + kind, role: "alertdialog", "aria-modal": "true", "aria-labelledby": "ov-h", "aria-describedby": "ov-p" },
      h("div", {},
        h("h2", { id: "ov-h" }, kind === "stop" ? "STOP" : kind === "wait" ? "One moment, please" : big),
        h("p", { id: "ov-p" }, kind === "say" ? small : msg),
        // the same message in the language chosen for staff on the care card
        kind !== "say" && staffLang !== "en" ? h("p", { class: "ov-tr", lang: staffLang }, OVERLAY_TR[staffLang][kind]) : null,
        btn,
        kind === "say" ? null : h("p", {}, h("button", { class: "linkbtn", type: "button", onclick: () => { if (confirm("End this visit now? Use this only if the person cannot respond or the visit cannot go on.")) doAct({ type: "end" }); } }, "Staff: the person can't respond - end the visit"))));
    document.body.append(overlay); outside().forEach(el => (el.inert = true)); btn.focus();
    if (kind === "stop" && navigator.vibrate) navigator.vibrate(120);
  }
  function painSheet() {
    const d = h("dialog", { "aria-labelledby": "pain-h" });
    const close = () => { d.close(); d.remove(); };
    d.append(h("div", { class: "sheet" }, h("h2", { id: "pain-h", lang: pl }, R.painQ),
      h("div", { class: "painsheet" },
        Array.from({ length: 11 }, (_, n) => { const b = h("button", { type: "button", "aria-label": `${n}${PAIN_WORDS[n] ? ", " + PAIN_WORDS[n] : ""}`, onclick: () => { close(); doAct({ type: "pain", value: n }); } }, String(n)); b.style.background = `hsl(${120 - n * 12} 70% ${prefs.calm ? 80 : 72}%)`; return b; }),
        h("div", { class: "w", "aria-hidden": "true", lang: pl }, h("span", {}, `0 ${R.none}`), h("span", {}, "5"), h("span", {}, `10 ${R.worst}`))),
      h("button", { class: "btn plain", type: "button", lang: pl, onclick: close }, R.cancel)));
    document.body.append(d); d.showModal();
    d.addEventListener("close", () => d.remove());
  }
  function updateBar() {
    const st = v.steps[s.i], bar = root.querySelector(".bar i"), lbl = root.querySelector("#elapsed");
    if (!bar || !st.sec[1] || s.done) return;
    const el = Math.floor((Date.now() - s.stepAt) / 1000);
    bar.style.width = Math.min(100, (el / st.sec[1]) * 100) + "%";
    lbl.textContent = el > st.sec[1] ? `${fmtClock(el)} - ${R.longer}` : fmtClock(el);
  }
  function draw() {
    const st = v.steps[s.i], nx = v.steps[s.i + 1];
    if (s.done) {
      dock.hidden = true;
      root.replaceChildren(h("div", { class: "now-card done-card" }, h("div", {}, h("span", { "aria-hidden": "true", class: "logo" }, "🎉")), h("h2", { tabindex: "-1", id: "done-h" }, s.ended ? "Visit ended." : both(R.done, "All done.")),
        h("ul", {}, sessionSummary(s, v).map(x => h("li", {}, x))),
        h("p", { class: "muted small" }, "This summary stays on this screen only. It disappears when you leave."),
        h("div", { class: "row" }, s.ended ? null : h("button", { class: "btn plain", type: "button", onclick: () => doAct({ type: "back" }) }, "‹ Back to last step"), h("a", { class: "btn primary", href: "#/" }, "Finish"))));
      root.querySelector("#done-h").focus();
      return;
    }
    dock.hidden = false;
    const t = stepIn(v, s.i, pl, prefs.easy), tn = nx ? stepIn(v, s.i + 1, pl, prefs.easy) : null;
    root.replaceChildren(
      h("div", { class: "roomhead" }, h("a", { href: `#/visit/${v.id}`, lang: pl }, R.preview), h("h1", {}, v.title)),
      h("div", { class: "prog", role: "progressbar", "aria-label": "Steps", "aria-valuemin": "1", "aria-valuemax": String(s.n), "aria-valuenow": String(s.i + 1), "aria-valuetext": `Step ${s.i + 1} of ${s.n}` },
        v.steps.map((_, k) => h("i", { class: k < s.i ? "done" : k === s.i ? "now" : "" }))),
      h("section", { class: "now-card", "aria-labelledby": "now-h" },
        h("div", { class: "lbl", lang: pl }, `${R.now} ${s.i + 1} ${R.of} ${s.n}`),
        h("h2", { id: "now-h", lang: t.lang }, t.title),
        t.feel ? h("p", { class: "feel", lang: t.lang }, h("strong", {}, R.feel + " "), t.feel) : null,
        // English for the staff member
        t.lang !== "en" ? h("p", { class: "muted small", lang: "en" }, h("strong", {}, `${st.t}. `), st.staff) : prefs.easy ? null : h("p", { class: "muted" }, st.staff),
        st.sec[1] ? [h("div", { class: "bar", "aria-hidden": "true" }, h("i", {})), h("div", { class: "small muted", lang: pl }, `${R.usually} ${fmtSecIn(st.sec, pl)} · `, h("span", { id: "elapsed" }, "0:00"))] : null,
        h("p", { class: "next-up", lang: pl }, tn ? [h("strong", {}, R.next + " "), tn.title] : h("strong", {}, R.last)),
        canSpeak ? h("button", { class: "ghost", type: "button", lang: pl, onclick: () => speak(`${t.title}. ${R.feel} ${t.feel}`, R.voice) }, R.read) : null),
      h("div", { class: "staffbar" },
        h("button", { class: "btn plain", type: "button", lang: pl, disabled: s.i === 0 || s.paused || null, onclick: () => doAct({ type: "back" }) }, both(R.back, "Back")),
        h("button", { class: "btn primary", type: "button", lang: pl, disabled: s.paused || null, onclick: () => doAct({ type: "next" }) }, nx ? both(R.nextBtn, "Next") : both(R.finish, "Finish"))),
      h("section", { class: "me", "aria-labelledby": "me-h" },
        h("h2", { id: "me-h", lang: pl }, R.answer),
        h("div", { class: "says" },
          h("button", { class: "btn", type: "button", lang: pl, onclick: painSheet }, R.pain),
          h("button", { class: "btn", type: "button", lang: pl, onclick: () => doAct({ type: "say", text: "Yes", big: both(R.yes, "Yes"), small: "" }) }, R.yes),
          h("button", { class: "btn", type: "button", lang: pl, onclick: () => doAct({ type: "say", text: "No", big: both(R.no, "No"), small: "" }) }, R.no),
          h("button", { class: "btn", type: "button", lang: pl, onclick: () => doAct({ type: "say", text: "Say again", big: R.again, small: pl === "en" ? "Slowly, please." : "Please say that again, slowly." }) }, R.again)),
        h("p", { class: "small muted" }, "Staff: STOP and Wait pause the steps until the person presses \"I'm ready\". Esc also means STOP.")));
    if (!dock.firstChild) dock.append(h("div", { class: "row big" },
      h("button", { class: "btn stopbtn", type: "button", lang: pl, onclick: () => doAct({ type: "stop" }), "aria-keyshortcuts": "Escape" }, "✋ " + R.stop),
      h("button", { class: "btn waitbtn", type: "button", lang: pl, "aria-label": R.wait, onclick: () => doAct({ type: "wait" }) }, "⏸ ", h("span", { class: "long" }, R.wait), h("span", { class: "short", "aria-hidden": "true" }, R.waitShort))));
    updateBar();
  }
  draw();
  return `In the room: ${v.title}`;
}
function fmtClock(s) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }

// ---------- make your own visit ----------
function make(editId) {
  const old = editId ? customs().find(c => c.id === editId) : null;
  const rows = h("div", {});
  const errs = h("div", { class: "errs", role: "alert" });
  const title = h("input", { type: "text", id: "m-title", maxlength: LIMITS.customTitle, value: old?.title || "", placeholder: "e.g. Allergy skin test" });
  function addRow(s = {}) {
    if (rows.children.length >= LIMITS.steps) { errs.textContent = `Use ${LIMITS.steps} steps or fewer.`; return; }
    const n = rows.children.length + 1;
    const f = (k, label, ph, ml = LIMITS.stepText) => { const id = `m${n}-${k}-${Math.random().toString(36).slice(2, 6)}`; return h("label", { class: "field", for: id }, h("span", {}, label), h("input", { type: "text", id, "data-k": k, maxlength: ml, value: s[k] || "", placeholder: ph })); };
    const row = h("fieldset", { class: "make-step" }, h("legend", {}, `Step ${n}`),
      f("t", "What happens", "e.g. Small scratches on the arm", LIMITS.stepTitle),
      h("div", { class: "two" }, f("feel", "You feel", "e.g. A light scratch, then itching"), f("min", "Minutes (optional)", "e.g. 15", 6)),
      h("details", { class: "more" }, h("summary", {}, "More: what staff do, see, hear"), f("staff", "What staff do", ""), f("see", "You see", ""), f("hear", "You hear", "")),
      h("button", { class: "ghost", type: "button", onclick: () => { row.remove(); renumber(); } }, "Remove step"));
    if (s.sec?.[1]) row.querySelector('[data-k="min"]').value = String(s.sec[1] / 60);
    rows.append(row);
  }
  function renumber() { [...rows.children].forEach((r, i) => (r.querySelector("legend").textContent = `Step ${i + 1}`)); }
  (old?.steps.length ? old.steps : [{}, {}, {}]).forEach(addRow);
  put(main, h("div", { class: "wrap" },
    h("a", { href: "#/" }, "‹ All visits"),
    h("h1", {}, old ? "Edit your visit" : "Write your own visit"),
    h("p", { class: "muted" }, "For a visit that is not on the list. Ask the clinic what will happen, or write it with a carer. It is saved only on this device."),
    h("div", { class: "card" }, h("label", { class: "field", for: "m-title" }, h("span", {}, "Name of the visit"), title)),
    rows,
    h("button", { class: "btn plain block", type: "button", onclick: () => { addRow(); rows.lastElementChild.querySelector("input").focus(); } }, "+ Add a step"),
    errs),
    h("div", { class: "dock" }, h("div", { class: "row" }, h("button", { class: "btn primary", type: "button", onclick: saveIt }, "Save visit"))));
  function saveIt() {
    const steps = [...rows.children].map(r => Object.fromEntries([...r.querySelectorAll("input[data-k]")].map(i => [i.dataset.k, i.value])));
    const { visit, errors } = makeCustomVisit({ id: old?.id?.replace(/^my-/, ""), title: title.value, steps });
    if (errors.length) { errs.textContent = errors.join(" "); return; }
    store.set("custom", [...customs().filter(c => c.id !== visit.id), visit]);
    location.hash = `#/visit/${visit.id}`;
  }
  return "Write your own visit";
}

// ---------- about ----------
function about() {
  put(main, h("div", { class: "wrap" },
    h("h1", {}, "Why HeadsUp"),
    h("div", { class: "card" },
      h("p", {}, "Many people skip or dread blood tests, shots and check-ups. Not because they do not care about their health, but because the visit itself is the hard part: not knowing what comes next, sudden touch, bright lights and noise, being asked to answer fast, and no easy way to say \"stop\"."),
      h("p", {}, "In a survey of 437 adults, autistic adults reported more unmet health care needs and less satisfaction with how they and their doctors communicated than non-autistic adults (Nicolaidis et al., 2013). A review of 119 studies found that fear of needles is common: most children, 20-50% of teenagers and 20-30% of young adults (McLenon & Rogers, 2019)."),
      h("p", {}, "HeadsUp is for autistic people, people with a learning disability, people with anxiety or a fear of needles, Deaf people, and the carers and staff who support them.")),
    h("div", { class: "card" },
      h("h2", {}, "What is different here"),
      h("p", {}, "Good tools already exist. The AASPIRE Healthcare Toolkit helps autistic adults write an accommodations report for their doctor (Nicolaidis et al., 2016). HeadsUp adds what happens during the visit itself: a step-by-step preview with senses and timing, a card in the staff member's language, and a screen for the room where STOP actually pauses the steps until the person is ready.")),
    h("div", { class: "card" },
      h("h2", {}, "Your privacy"),
      h("ul", {},
        h("li", {}, "No account, no tracking, no cookies, no server storage. The site is plain files."),
        h("li", {}, "Your card, worries and own visits are saved in this browser only."),
        h("li", {}, "A shared card travels inside the link after the # sign. Browsers do not send that part to any server."),
        h("li", {}, "Works offline after the first visit.")),
      h("button", { class: "btn plain", type: "button", onclick: () => { if (confirm("Delete your card, marked steps, own visits and display settings from this device?")) { store.clear(); prefs = { plang: "en", size: "1", easy: false, calm: false, dark: false, still: false }; applyPrefs(); toast("Deleted from this device"); } } }, "Delete everything on this device")),
    h("div", { class: "card" },
      h("h2", {}, "Accessibility"),
      h("ul", {},
        h("li", {}, "Atkinson Hyperlegible font, designed by the Braille Institute for low-vision readers."),
        h("li", {}, "Three text sizes, easy read, calm colours, dark mode and a no-motion switch."),
        h("li", {}, "Works with a keyboard (Esc = STOP in the room). Built with screen-reader labels and announcements, and checked with axe-core on every page in automated tests. Not yet tested by screen-reader users."),
        h("li", {}, "Read aloud uses your device's own voice."))),
    h("div", { class: "card" },
      h("h2", {}, "Sources"),
      h("ol", { class: "src small" },
        h("li", {}, "Nicolaidis C, et al. Comparison of healthcare experiences in autistic and non-autistic adults. J Gen Intern Med. 2013;28(6):761-769. doi:10.1007/s11606-012-2262-7"),
        h("li", {}, "Nicolaidis C, et al. The development and evaluation of an online healthcare toolkit for autistic adults and their primary care providers. J Gen Intern Med. 2016;31(10):1180-1189. doi:10.1007/s11606-016-3763-6"),
        h("li", {}, "McLenon J, Rogers MAM. The fear of needles: a systematic review and meta-analysis. J Adv Nurs. 2019;75(1):30-42. doi:10.1111/jan.13818"),
        h("li", {}, "Step content follows public patient information from the NHS (blood tests, ECG, X-rays), the CDC (15-minute wait after vaccination), the American Heart Association (resting before a blood pressure reading), RadiologyInfo.org from the American College of Radiology and RSNA (MRI, chest X-ray), the NHS (MRI scan, cervical screening) and the American Dental Association (dental check-ups).")),
      h("p", { class: "small muted" }, "HeadsUp does not give medical advice. Made by a biomedical engineering student at Yonsei University. Open source: ",
        h("a", { href: "https://github.com/pineapplesour/headsup/issues" }, "tell me if a step is wrong or missing"), ".")),
  ));
  return "About";
}
function notFound() { main.append(h("div", { class: "wrap" }, h("h1", {}, "Not found"), h("p", {}, "This visit is not on this device."), h("a", { class: "btn primary", href: "#/" }, "All visits"))); return "Not found"; }

if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
