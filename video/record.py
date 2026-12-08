"""Record the HeadsUp demo video by driving the real app, with narration timed to each scene.

usage: python video/record.py BASE_URL OUT_DIR
  1. edge-tts narrates each scene of video/scenes.json
  2. Playwright drives the app; CDP screencast frames are kept with wall-clock timestamps
  3. ffmpeg builds a constant 30 fps video and lays the narration under it -> OUT_DIR/demo.mp4 (+ demo.srt)
Captions are drawn on the page (bottom bar), so the video and the .srt say the same thing.
"""
import sys, os, json, time, subprocess, re, base64
from playwright.sync_api import sync_playwright

BASE, OUT = sys.argv[1].rstrip("/") + "/", os.path.abspath(sys.argv[2])
HERE = os.path.dirname(os.path.abspath(__file__))
os.makedirs(OUT, exist_ok=True)
W, H = 1280, 800
EDGE = os.path.expanduser("~/miniconda3/bin/edge-tts")
VOICE = "en-US-AndrewNeural"
CHROME = os.path.expanduser("~/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome")
scenes = json.load(open(os.path.join(HERE, "scenes.json")))
for s in scenes:
    mp3 = os.path.join(OUT, f"tts_{s['id']}.mp3")
    if not os.path.exists(mp3):
        subprocess.run([EDGE, "--voice", VOICE, "--rate=+6%", "--text", s["say"], "--write-media", mp3], check=True, capture_output=True)
    s["dur"] = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3], capture_output=True, text=True).stdout.strip())
    print(s["id"], round(s["dur"], 1), flush=True)

OVERLAY = """
(() => { if (document.getElementById('demo-cap')) return;
  const st = document.createElement('style');
  st.textContent = `#demo-cap{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);max-width:1040px;width:max-content;background:rgba(25,31,40,.88);color:#fff;font:600 21px/1.4 -apple-system,Segoe UI,sans-serif;padding:12px 22px;border-radius:14px;z-index:2147483646;text-align:center;pointer-events:none}
  #demo-cap:empty{display:none} #demo-cur{position:fixed;left:640px;top:400px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(49,130,246,.35);border:2px solid #3182f6;z-index:2147483647;pointer-events:none;transition:left .55s ease,top .55s ease}`;
  document.documentElement.appendChild(st);
  const c = document.createElement('div'); c.id = 'demo-cap'; document.documentElement.appendChild(c);
  const k = document.createElement('div'); k.id = 'demo-cur'; document.documentElement.appendChild(k);
})()"""
srt, PUMP = [], [None]
t0 = None


def now(): return time.time() - t0
def nap(sec=0.05):
    PUMP[0].wait_for_timeout(int(sec * 1000)) if PUMP[0] else time.sleep(sec)


def cap(pg, text):
    pg.evaluate(OVERLAY); pg.evaluate("t => { document.getElementById('demo-cap').textContent = t }", text)


def chunks(text):
    parts = re.split(r"(?<=[.!?:])\s+", text); out, cur = [], ""
    for p in parts:
        if len(cur) + len(p) > 110 and cur: out.append(cur); cur = p
        else: cur = (cur + " " + p).strip()
    return out + ([cur] if cur else [])


def scene(pg, sid, actions):
    s = next(x for x in scenes if x["id"] == sid); start = now(); s["start"] = start
    parts = chunks(s["say"]); total = sum(len(p) for p in parts); marks, acc = [], 0
    for p in parts: marks.append((start + s["dur"] * acc / total, p)); acc += len(p)
    st = {"i": 0}
    def tick():
        while st["i"] < len(marks) and now() >= marks[st["i"]][0]:
            cap(pg, marks[st["i"]][1]); st["i"] += 1
    tick(); actions(tick)
    while now() < start + s["dur"] + 0.6: tick(); nap()
    for k, (t, p) in enumerate(marks):
        srt.append((t, marks[k + 1][0] if k + 1 < len(marks) else start + s["dur"] + 0.3, p))


def wait(sec, tick):
    t = time.time()
    while time.time() - t < sec: tick(); nap(0.05)


def move(pg, sel, tick, dx=None, dy=None):
    box = pg.locator(sel).first.bounding_box()
    x = box["x"] + (box["width"] / 2 if dx is None else dx); y = box["y"] + (box["height"] / 2 if dy is None else dy)
    pg.evaluate(OVERLAY)
    pg.evaluate("([x,y]) => { const c = document.getElementById('demo-cur'); c.style.left = x + 'px'; c.style.top = y + 'px'; }", [x, y])
    wait(0.65, tick); return x, y


def click(pg, sel, tick, pause=0.5, dx=None, dy=None):
    x, y = move(pg, sel, tick, dx, dy)
    if dx is None: pg.locator(sel).first.click()
    else:  # re-measure after the cursor animation: a smooth scroll may still have been moving the page
        box = pg.locator(sel).first.bounding_box(); pg.mouse.click(box["x"] + dx, box["y"] + (box["height"] / 2 if dy is None else dy))
    wait(pause, tick)


def scroll_to(pg, y, tick, sec=0.8):
    pg.evaluate("y => window.scrollTo({top: y, behavior: 'smooth'})", y); wait(sec, tick)


CARD = """<html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#f2f4f6;font-family:-apple-system,Segoe UI,sans-serif;color:#191f28">
<div style="max-width:1080px;padding:40px">%s</div></body></html>"""
TITLE = CARD % """<div style="font-size:28px;font-weight:700;color:#1b64da;margin-bottom:24px">👋 HeadsUp</div>
<div style="font-size:60px;font-weight:800;line-height:1.15;letter-spacing:-.03em">Know every step<br>before it happens.</div>
<div style="font-size:24px;color:#4e5968;margin-top:26px">Step previews, a care card for staff, and a STOP that really stops.<br>For anyone who finds medical visits hard.</div>"""
WHY = CARD % """<div style="font-size:24px;color:#4e5968;margin-bottom:10px">Survey of 437 adults (Nicolaidis et al., J Gen Intern Med 2013)</div>
<div style="font-size:44px;font-weight:800;line-height:1.2;letter-spacing:-.02em;margin-bottom:40px">Autistic adults reported <span style="color:#c91f30">more unmet health care needs</span><br><span style="display:block;margin-top:10px;font-size:30px;color:#4e5968">and less satisfaction with patient-doctor communication</span></div>
<div style="font-size:24px;color:#4e5968;margin-bottom:10px">Review of 119 studies (McLenon &amp; Rogers, J Adv Nurs 2019)</div>
<div style="font-size:44px;font-weight:800;line-height:1.2;letter-spacing:-.02em">Fear of needles: <span style="color:#c91f30">20-50%</span> of teenagers,<br><span style="color:#c91f30">20-30%</span> of young adults</div>"""
LIMIT = CARD % """<div style="font-size:40px;font-weight:800;letter-spacing:-.02em;margin-bottom:22px">What it can't do (yet)</div>
<div style="font-size:24px;line-height:1.55">Not medical advice. Clinics differ, so steps are typical, not exact.<br>Not yet tested with patients or clinic staff. That is the next step.</div>
<div style="font-size:20px;line-height:1.6;color:#4e5968;margin-top:30px;background:#fff;border-radius:18px;padding:20px 24px">
<b>Built during AccessHack:</b> all code, content and tests, solo.<br>
<b>Content:</b> public patient information (NHS, CDC, American Heart Association).<br>
<b>AI help:</b> Claude assisted with code and text. Narration is synthetic.</div>"""
CLOSE = CARD % """<div style="font-size:28px;font-weight:700;color:#1b64da;margin-bottom:24px">👋 HeadsUp</div>
<div style="font-size:56px;font-weight:800;line-height:1.2;letter-spacing:-.03em">Know every step.<br>Say what helps. Say stop.</div>
<div style="font-size:23px;color:#4e5968;margin-top:26px">headsup-visit.pages.dev · github.com/pineapplesour/headsup<br>Hyeongbin Park, Biomedical Engineering, Yonsei University</div>"""


def top_of(pg, sel): return pg.evaluate("s => document.querySelector(s).getBoundingClientRect().top + window.scrollY", sel)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME)
    ctx = b.new_context(viewport={"width": W, "height": H}, bypass_csp=True)  # only so the recorder can draw captions; the app itself is unchanged
    ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE.rstrip("/"))
    pg = ctx.new_page(); PUMP[0] = pg
    pg.goto(BASE); pg.wait_for_load_state("networkidle"); pg.evaluate("localStorage.clear()")
    fdir = os.path.join(OUT, "frames"); os.makedirs(fdir, exist_ok=True)
    for f in os.listdir(fdir): os.remove(os.path.join(fdir, f))
    frames = []; cdp = ctx.new_cdp_session(pg)
    def on_frame(ev):
        fn = os.path.join(fdir, f"{len(frames):05d}.jpg")
        open(fn, "wb").write(base64.b64decode(ev["data"])); frames.append((ev["metadata"]["timestamp"], fn))
        try: cdp.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]})
        except Exception: pass
    cdp.on("Page.screencastFrame", on_frame)
    pg.set_content(TITLE)
    cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 92, "maxWidth": W, "maxHeight": H, "everyNthFrame": 1})
    t0 = time.time()
    scene(pg, "title", lambda tick: None)
    scene(pg, "why", lambda tick: pg.set_content(WHY))

    def home(tick):
        pg.goto(BASE); pg.wait_for_load_state("networkidle"); wait(1.0, tick)
        move(pg, ".grid li:nth-child(1) .visit", tick); wait(0.8, tick); move(pg, ".grid li:nth-child(6) .visit", tick); wait(0.8, tick); move(pg, ".grid li:nth-child(7) .visit", tick)
    scene(pg, "home", home)

    def preview(tick):
        click(pg, ".grid li:nth-child(1) .visit", tick, pause=1.0)
        scroll_to(pg, top_of(pg, ".step:nth-child(3)") - 90, tick, 1.0); move(pg, ".step:nth-child(3) .sense", tick); wait(2.0, tick); move(pg, ".step:nth-child(3) .time", tick)
    scene(pg, "preview", preview)

    def worry(tick):
        scroll_to(pg, top_of(pg, ".step:nth-child(5)") - 90, tick, 1.0); move(pg, ".step:nth-child(5) .sense div:nth-child(3)", tick); wait(1.5, tick)
        move(pg, ".step:nth-child(5) .cope", tick); wait(1.5, tick); click(pg, ".step:nth-child(5) .chk", tick, pause=1.0)
    scene(pg, "worry", worry)

    def easy(tick):
        scroll_to(pg, 0, tick, 0.4); click(pg, "#btn-settings", tick, pause=0.6)
        click(pg, "label.switch:has(input[name=easy])", tick, pause=0.4); click(pg, "label.switch:has(input[name=calm])", tick, pause=0.4)
        click(pg, "label:has(input[name=size][value='1.2'])", tick, pause=0.8); click(pg, "dialog .btn.primary", tick, pause=1.2)
        scroll_to(pg, top_of(pg, ".step:nth-child(2)") - 90, tick, 1.0)
    scene(pg, "easy", easy)

    def card(tick):
        pg.evaluate("localStorage.setItem('headsup.prefs', JSON.stringify({size:'1'}))"); pg.goto(BASE + "#/visit/blood"); pg.reload(); pg.wait_for_selector(".step")
        click(pg, "text=Make my card", tick, pause=1.0); pg.fill("#c-name", "Sam")
        scroll_to(pg, top_of(pg, ".opt.sug") - 200, tick, 1.0); move(pg, ".opt.sug", tick); wait(1.0, tick)
        for t in ["Count down 3-2-1 first", "Don't show me the needle", "If I raise my hand, pause"]:
            click(pg, f"label.opt:has-text(\"{t}\")", tick, pause=0.4)
        scroll_to(pg, 0, tick, 0.6)
        for t in ["Tell me before you touch me", "Give me time to answer"]:
            click(pg, f"label.opt:has-text(\"{t}\")", tick, pause=0.4)
        move(pg, ".carecard", tick)
    scene(pg, "card", card)

    def lang(tick):
        click(pg, ".langs button:has-text('Español')", tick, pause=2.0); click(pg, ".langs button:has-text('한국어')", tick, pause=2.0); click(pg, ".langs button:has-text('English')", tick, pause=0.6)
    scene(pg, "lang", lang)

    def share(tick):
        scroll_to(pg, top_of(pg, ".qr") - 300, tick, 0.8); move(pg, ".qr", tick); wait(2.0, tick); move(pg, "text=Copy link", tick)
    scene(pg, "share", share)

    def staff(tick):
        # open the staff view the same way a scanned QR would: the link built by the app
        url = pg.evaluate("async () => { document.querySelector('.share .btn.soft').click(); await new Promise(r => setTimeout(r, 300)); return navigator.clipboard.readText() }")
        pg.goto(url); pg.wait_for_selector(".carecard"); wait(1.0, tick); move(pg, ".banner", tick); wait(1.5, tick)
        click(pg, ".langs button:has-text('Español')", tick, pause=1.5); move(pg, ".carecard ul", tick)
    scene(pg, "staff", staff)

    def room(tick):
        pg.goto(BASE + "#/room/blood"); pg.wait_for_selector(".now-card"); wait(1.0, tick)
        move(pg, "#now-h", tick); wait(1.0, tick); click(pg, ".staffbar .btn.primary", tick, pause=1.0); click(pg, ".staffbar .btn.primary", tick, pause=1.0)
        move(pg, ".bar", tick); wait(1.5, tick); move(pg, ".next-up", tick)
    scene(pg, "room", room)

    def stop(tick):
        click(pg, ".stopbtn", tick, pause=3.5); click(pg, "text=I'm ready to go on", tick, pause=0.8)
    scene(pg, "stop", stop)

    def pain(tick):
        click(pg, ".staffbar .btn.primary", tick, pause=0.6); click(pg, ".staffbar .btn.primary", tick, pause=0.8)
        click(pg, "text=Pain 0-10", tick, pause=1.0); click(pg, ".painsheet button:has-text('6')", tick, pause=2.5); click(pg, ".overlay .btn", tick, pause=0.5)
        click(pg, "text=Say again", tick, pause=2.0); click(pg, ".overlay .btn", tick, pause=0.5)
    scene(pg, "pain", pain)

    def done(tick):
        for _ in range(3): pg.click(".staffbar .btn.primary"); wait(0.25, tick)
        move(pg, ".done-card ul", tick)
    scene(pg, "done", done)

    def make(tick):
        pg.goto(BASE + "#/make"); pg.wait_for_selector("#m-title"); wait(0.6, tick)
        pg.fill("#m-title", "Allergy skin test"); ins = pg.locator(".make-step input[data-k='t']")
        ins.nth(0).fill("Arm on the table"); ins.nth(1).fill("Tiny scratches with drops"); ins.nth(2).fill("Wait and do not scratch")
        pg.locator(".make-step input[data-k='min']").nth(2).fill("15"); wait(1.2, tick); click(pg, "text=Save visit", tick, pause=1.5)
    scene(pg, "make", make)

    def a11y(tick):
        pg.goto(BASE + "#/about"); pg.wait_for_selector("h1"); wait(0.6, tick)
        scroll_to(pg, top_of(pg, ".card:nth-of-type(3)") - 100, tick, 1.2); wait(2.0, tick); scroll_to(pg, top_of(pg, ".card:nth-of-type(4)") - 100, tick, 1.2)
    scene(pg, "a11y", a11y)
    scene(pg, "limits", lambda tick: pg.set_content(LIMIT))
    scene(pg, "close", lambda tick: pg.set_content(CLOSE))
    wait(1.0, lambda: None)
    t_end = time.time()
    cdp.send("Page.stopScreencast"); ctx.close(); b.close()

keep = sorted(frames)
seq = os.path.join(OUT, "seq"); os.makedirs(seq, exist_ok=True)
for f in os.listdir(seq): os.remove(os.path.join(seq, f))
j, nout = 0, int((t_end - t0) * 30)
for k in range(nout):
    t = t0 + k / 30
    while j + 1 < len(keep) and keep[j + 1][0] <= t: j += 1
    os.symlink(keep[j][1], os.path.join(seq, f"{k:06d}.jpg"))
vid = os.path.join(OUT, "screen.mp4")
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "30", "-i", os.path.join(seq, "%06d.jpg"), "-vf", f"scale={W}:{H}",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", vid], check=True)


def ts(t):
    t = max(t, 0); h = int(t // 3600); m = int(t % 3600 // 60); s = t % 60
    return f"{h:02d}:{m:02d}:{s:06.3f}".replace(".", ",")


with open(os.path.join(OUT, "demo.srt"), "w") as f:
    for i, (a, bb, txt) in enumerate(srt, 1): f.write(f"{i}\n{ts(a)} --> {ts(bb)}\n{txt}\n\n")
inputs, fl = ["-i", vid], []
for k, s in enumerate(scenes):
    inputs += ["-i", os.path.join(OUT, f"tts_{s['id']}.mp3")]; fl.append(f"[{k + 1}:a]adelay={int(s['start'] * 1000)}:all=1[a{k}]")
mix = "".join(f"[a{k}]" for k in range(len(scenes))) + f"amix=inputs={len(scenes)}:normalize=0,loudnorm=I=-16:TP=-1.5[a]"
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(fl) + ";" + mix, "-map", "0:v", "-map", "[a]",
                "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "160k",
                os.path.join(OUT, "demo.mp4")], check=True)
json.dump([{k: s[k] for k in ("id", "say", "start", "dur")} for s in scenes], open(os.path.join(OUT, "timeline.json"), "w"), indent=1)
print("done", os.path.join(OUT, "demo.mp4"), round(t_end - t0, 1), "s")
