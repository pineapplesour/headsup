import { test } from "node:test";
import assert from "node:assert/strict";
import { stepIn, safeDecode, encodeCard, decodeCard, normCard, cardText, cardPlain, fmtSec, makeCustomVisit, newSession, act, sessionSummary, suggestFromWorries, getVisit } from "../site/engine.mjs";
import { VISITS, ACC, COPING, TITLES_TR, STEP_TR, ROOM_TR, OVERLAY_TR } from "../site/data.mjs";

test("card round-trips through the share code", () => {
  const st = { name: "Min-jun", visit: "blood", acc: ["c_warn", "p_count", "p_lie", "s_noise"], worries: [4, 2], signal: "button", note: "I flap my hands when nervous. Ça va, 괜찮아요.", lang: "ko" };
  const code = encodeCard(st);
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  const back = decodeCard(code);
  assert.deepEqual(back, normCard(st));
  assert.deepEqual(back.worries, [2, 4]);
});
test("share code stays short enough for a QR code", () => {
  const st = { name: "x".repeat(40), visit: "dental", acc: ACC.map(a => a.id), worries: [0, 1, 2, 3, 4, 5], note: "가".repeat(280) };
  assert.ok(encodeCard(st).length < 1500, encodeCard(st).length);
});
test("bad or hostile codes are refused, not crashed on", () => {
  for (const s of ["", "%%%", "abc", btoa("[2]"), "A".repeat(5000), encodeCard({}).slice(0, 5)]) assert.equal(decodeCard(s), null, s);
  const evil = Buffer.from(JSON.stringify([1, "<img src=x onerror=alert(1)>", "nope", "zz", "99.-1.x", "boom", "n", "xx"])).toString("base64url");
  const c = decodeCard(evil);
  assert.equal(c.visit, ""); assert.deepEqual(c.acc, []); assert.deepEqual(c.worries, []); assert.equal(c.signal, "hand"); assert.equal(c.lang, "en");
  assert.equal(c.name, "<img src=x onerror=alert(1)>"); // kept as text; the UI must only ever set textContent
});
test("opposite needle preferences cannot both be on", () => {
  assert.deepEqual(normCard({ acc: ["p_noshow", "p_show"] }).acc, ["p_show"]);
  assert.deepEqual(normCard({ acc: ["p_show", "p_noshow"] }).acc, ["p_noshow"]);
});
test("every visit and step title is translated", () => {
  for (const v of VISITS) { assert.ok(TITLES_TR[v.id], v.id); assert.equal(TITLES_TR[v.id].s.length, v.steps.length, v.id); for (const p of TITLES_TR[v.id].s) assert.ok(p[0] && p[1]); }
});
test("every accommodation has all three languages", () => {
  for (const a of ACC) for (const l of ["me", "en", "es", "ko"]) assert.ok(a[l] && a[l].length > 5, a.id + l);
});
test("coping ideas point at real accommodations; steps point at real coping ideas", () => {
  for (const [k, c] of Object.entries(COPING)) if (c.acc) assert.ok(ACC.some(a => a.id === c.acc), k);
  for (const v of VISITS) for (const s of v.steps) { for (const c of s.cope) assert.ok(COPING[c], v.id + c); for (const f of ["t", "easy", "staff", "see", "hear", "feel"]) assert.ok(s[f], v.id + s.t + f); assert.ok(s.sec[0] <= s.sec[1]); }
});
test("card text in Spanish includes the stop signal and worried steps", () => {
  const t = cardText({ visit: "blood", acc: ["p_stop", "c_warn"], worries: [4], signal: "word" }, "es");
  assert.equal(t.groups.length, 2);
  assert.ok(t.groups.find(g => g.id === "care").items[0].includes("decir \"para\""));
  assert.deepEqual(t.worried, ["La aguja"]);
  assert.equal(cardText({ visit: "blood", worries: [4] }, "en").worried[0], "The needle");
  assert.ok(cardPlain({ acc: ["c_warn"] }, "ko").includes("만지기 전에"));
});
test("worries suggest matching card items", () => {
  assert.deepEqual(suggestFromWorries("blood", [4]), ["p_count", "p_noshow", "p_numb", "p_lie", "p_stim"]);
  assert.deepEqual(suggestFromWorries("nope", [1]), []);
});
test("durations read naturally", () => {
  assert.equal(fmtSec([20, 60]), "20 sec to 1 min");
  assert.equal(fmtSec([900, 900]), "about 15 min");
  assert.equal(fmtSec([0, 30]), "a few seconds");
  assert.equal(fmtSec([300, 900]), "5-15 min");
  assert.equal(fmtSec([10, 60]), "10 sec to 1 min");
});
test("custom visits are validated", () => {
  assert.deepEqual(makeCustomVisit({ title: "", steps: [] }).errors.length, 2);
  const { visit } = makeCustomVisit({ title: "  Allergy   skin test ", steps: [{ t: "Arm on table", feel: "cool", min: "1,5" }, { t: "" }] });
  assert.equal(visit.title, "Allergy skin test"); assert.equal(visit.steps.length, 1); assert.deepEqual(visit.steps[0].sec, [90, 90]);
  assert.equal(makeCustomVisit({ title: "x", steps: Array(16).fill({ t: "a" }) }).errors[0], "Use 15 steps or fewer.");
});
test("room session: stop freezes the steps until the person resumes", () => {
  const v = getVisit("vaccine");
  let s = newSession(v, 0);
  s = act(s, { type: "next" }, 1000); assert.equal(s.i, 1);
  s = act(s, { type: "stop" }, 2000); assert.ok(s.paused);
  assert.equal(act(s, { type: "next" }, 3000).i, 1, "next ignored while stopped");
  assert.equal(act(s, { type: "back" }, 3000).i, 1, "back ignored while stopped");
  s = act(s, { type: "resume" }, 4000); s = act(s, { type: "pain", value: 6 }, 5000); s = act(s, { type: "pain", value: 11 }, 5000);
  for (let k = 0; k < 10; k++) s = act(s, { type: "next" }, 60000 * (k + 1));
  assert.ok(s.done); assert.equal(s.i, v.steps.length - 1);
  const sum = sessionSummary(s, v);
  assert.match(sum[0], /finished/); assert.match(sum[1], /stop 1 time\./); assert.match(sum.join(" "), /Highest pain: 6 out of 10, at "Show your upper arm"/);
});

test("a visit the person wrote travels inside the card", () => {
  const st = { visit: "my-allergy-ab12", cv: { t: "Allergy skin test", w: ["Tiny scratches", ""] }, acc: ["c_warn"] };
  const back = decodeCard(encodeCard(st));
  assert.deepEqual(back.cv, { t: "Allergy skin test", w: ["Tiny scratches"] });
  const t = cardText(back, "ko"); assert.equal(t.visit, "Allergy skin test"); assert.deepEqual(t.worried, ["Tiny scratches"]);
  assert.equal(normCard({ visit: "my-x" }).visit, "", "custom id without its data is dropped");
});
test("bidi override characters are stripped from shared text", () => {
  assert.equal(decodeCard(encodeCard({ name: "Sam\u202Eevil", note: "a\u2066b" })).name, "Samevil");
});
test("new visits are complete", () => {
  for (const id of ["mri", "cervical"]) assert.ok(getVisit(id).steps.length >= 6);
});

test("every step has Spanish and Korean patient text", () => {
  for (const v of VISITS) for (const l of ["es", "ko"]) {
    assert.equal(STEP_TR[v.id][l].length, v.steps.length, v.id + l);
    for (const [a, b] of STEP_TR[v.id][l]) assert.ok(a && b, v.id + l);
  }
  assert.equal(stepIn(getVisit("blood"), 4, "ko").title, "바늘이 따끔해요");
  assert.equal(stepIn(getVisit("blood"), 4, "en").title, "A quick sharp pinch");
  assert.equal(stepIn(getVisit("blood"), 4, "en", false).title, "The needle");
  for (const l of ["en", "es", "ko"]) assert.deepEqual(Object.keys(ROOM_TR[l]), Object.keys(ROOM_TR.en));
  for (const l of ["en", "es", "ko"]) assert.ok(OVERLAY_TR[l].stop.length > 40);
});
test("broken percent escapes in links do not throw", () => {
  assert.equal(safeDecode("%"), "%"); assert.equal(safeDecode("a%20b"), "a b");
});
test("staff can end a visit even while stopped", () => {
  const v = getVisit("blood"); let s = newSession(v, 0);
  s = act(s, { type: "next" }, 1000); s = act(s, { type: "stop" }, 2000); s = act(s, { type: "end" }, 60000);
  assert.ok(s.done && !s.paused); assert.match(sessionSummary(s, v)[0], /ended early by staff at step 2 of 7/);
});
