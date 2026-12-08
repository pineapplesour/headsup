"""E2E test + axe-core accessibility scan + screenshots.
usage: python e2e/smoke.py BASE_URL SHOTDIR      (serve first: python3 tools/serve.py 8961)"""
import sys, os, json, re
from playwright.sync_api import sync_playwright

BASE, OUT = sys.argv[1].rstrip("/") + "/", sys.argv[2]
os.makedirs(OUT, exist_ok=True)
HERE = os.path.dirname(os.path.abspath(__file__))
AXE = open(os.path.join(HERE, "..", "node_modules", "axe-core", "axe.min.js")).read()
CHROME = os.path.expanduser("~/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome")
fails, errs, foreign = [], [], []


def check(c, msg):
    print(("ok  " if c else "FAIL"), msg)
    if not c: fails.append(msg)


def axe(pg, label):
    junk(pg, label)
    pg.evaluate(AXE)  # injected as a test-only script (CSP allows page eval from devtools protocol)
    r = pg.evaluate("""async () => { const r = await axe.run(document, { runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] });
        return r.violations.map(v => v.id + ' (' + v.impact + '): ' + v.nodes.slice(0,3).map(n => n.target.join(' ')).join(' | ')); }""")
    check(not r, f"axe {label}: {'clean' if not r else r}")


def junk(pg, label):
    text = pg.evaluate("document.body.innerText")
    bad = [w for w in ("null", "undefined", "NaN") if re.search(r"(^|\W)" + w + r"(\W|$)", text)] + (["[object"] if "[object" in text else [])
    check(not bad, f"no stray {bad} text on {label}")


def shot(pg, name, full=True):
    pg.evaluate("window.scrollTo(0,0)")
    pg.wait_for_timeout(150)
    pg.screenshot(path=f"{OUT}/{name}.png", full_page=full)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME)
    for name, vw, vh in [("desk", 1440, 900), ("phone", 390, 844)]:
        ctx = b.new_context(viewport={"width": vw, "height": vh}, device_scale_factor=2 if name == "phone" else 1)
        ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE.rstrip("/"))
        pg = ctx.new_page()
        pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("request", lambda r: (not r.url.startswith(BASE.rstrip("/"))) and not r.url.startswith("data:") and foreign.append(r.url))

        # home
        pg.goto(BASE); pg.wait_for_selector(".visit")
        check(pg.locator(".visit").count() == 9, f"{name}: 8 visits + make-your-own")
        axe(pg, f"{name} home"); shot(pg, f"{name}-1-home")

        # preview + worries
        pg.click("text=Blood test"); pg.wait_for_selector(".step")
        check(pg.locator(".step").count() == 7, f"{name}: blood test has 7 steps")
        check("20 sec to 1 min" in pg.text_content(".step:nth-child(3)"), f"{name}: tourniquet time shown")
        pg.locator(".step:nth-child(5) .chk").click()
        check("worry" in pg.get_attribute(".step:nth-child(5)", "class"), f"{name}: needle step marked")
        check(pg.is_visible(".tip"), f"{name}: worry tip shown")
        axe(pg, f"{name} preview"); shot(pg, f"{name}-2-preview")

        # card builder with suggestions from the worry
        pg.click("text=Make my card"); pg.wait_for_selector(".groups")
        check(pg.locator(".opt.sug").count() == 5, f"{name}: 5 suggestions from the needle step (got {pg.locator('.opt.sug').count()})")
        check(pg.input_value("#c-visit") == "blood", f"{name}: visit carried over")
        pg.fill("#c-name", "Sam")
        for t in ["Tell me before you touch me", "Count down 3-2-1 first", "Don't show me the needle", "If I raise my hand, pause", "Noise is hard for me"]:
            pg.click(f"label.opt:has-text(\"{t}\")")
        pg.click("label.opt:has-text(\"Show me the tools first\")")
        check(not pg.is_checked("label.opt:has-text(\"Don't show me the needle\") input"), f"{name}: opposite preference switched off")
        pg.click("label.opt:has-text(\"Show me the tools first\")"); pg.click("label.opt:has-text(\"Don't show me the needle\")")
        pg.select_option("#c-signal", "button")
        pg.fill("#c-note", "I rock a little when nervous. It helps me stay still for the needle.")
        txt = pg.text_content(".carecard")
        check("Say what you will do before you touch me." in txt and "The needle" in txt and "pressing STOP in this app" in txt, f"{name}: English card content")
        check(pg.locator(".qr canvas").count() == 1, f"{name}: QR shown")
        axe(pg, f"{name} card"); shot(pg, f"{name}-3-card")
        pg.click(".langs button:has-text('한국어')")
        check("만지기 전에" in pg.text_content(".carecard"), f"{name}: Korean card")
        pg.click(".langs button:has-text('Español')")
        check("Dígame lo que va a hacer" in pg.text_content(".carecard"), f"{name}: Spanish card")
        shot(pg, f"{name}-3b-card-es")
        pg.click("text=Copy link"); pg.wait_for_timeout(200)
        link = pg.evaluate("navigator.clipboard.readText()")
        check("#/show/" in link and "Sam" not in link, f"{name}: share link has encoded card (not plain text)")

        # staff opens the link on another device (fresh context = empty storage)
        c2 = b.new_context(viewport={"width": vw, "height": vh}, device_scale_factor=2 if name == "phone" else 1)
        p2 = c2.new_page(); p2.on("pageerror", lambda e: errs.append(str(e)))
        p2.goto(link); p2.wait_for_selector(".carecard")
        t2 = p2.text_content(".carecard")
        check("Sam" in t2 and "Cuente 3-2-1" in t2 and "Me balanceo" not in t2 and "I rock a little" in t2, f"{name}: staff sees the shared card in Spanish with the note")
        check(p2.evaluate("localStorage.length") == 0, f"{name}: staff device stores nothing")
        axe(p2, f"{name} staff view"); shot(p2, f"{name}-4-staff")
        p2.goto(BASE + "#/show/AAAA"); p2.wait_for_timeout(200)
        check("broken" in p2.text_content("h1"), f"{name}: broken link handled")
        c2.close()

        # in the room
        pg.goto(BASE + "#/room/vaccine"); pg.wait_for_selector(".now-card")
        check("step 1 of 6" in pg.text_content(".now-card .lbl"), f"{name}: room starts at step 1")
        pg.click("text=Next step ›")
        check("Show your upper arm" in pg.text_content("#now-h"), f"{name}: next step")
        axe(pg, f"{name} room"); shot(pg, f"{name}-5-room", full=False)
        pg.click(".stopbtn"); pg.wait_for_selector(".overlay.stop")
        check(pg.evaluate("document.activeElement.textContent") == "I'm ready to go on", f"{name}: focus moves to resume")
        axe(pg, f"{name} stop overlay"); shot(pg, f"{name}-6-stop", full=False)
        pg.click("text=I'm ready to go on")
        check(pg.locator(".overlay").count() == 0, f"{name}: resumed")
        pg.keyboard.press("Escape"); pg.wait_for_selector(".overlay.stop")
        check(True, f"{name}: Esc = STOP")
        pg.click("text=I'm ready to go on")
        pg.click("text=Pain 0-10"); pg.wait_for_selector(".painsheet")
        shot(pg, f"{name}-7-pain", full=False)
        pg.click(".painsheet button:has-text('6')"); pg.wait_for_selector(".overlay.say")
        check("6 / 10" in pg.text_content(".overlay h2"), f"{name}: pain shown big")
        pg.click(".overlay .btn")
        for _ in range(5): pg.click(".staffbar .btn.primary")
        check("All done" in pg.text_content(".room"), f"{name}: finished")
        check("Highest pain: 6 out of 10" in pg.text_content(".room") and "stop 2 times" in pg.text_content(".room"), f"{name}: summary")
        shot(pg, f"{name}-8-done", full=False)

        # make your own
        pg.goto(BASE + "#/make"); pg.wait_for_selector("#m-title")
        pg.click("text=Save visit")
        check("Give the visit a name" in pg.text_content(".errs"), f"{name}: empty visit refused")
        pg.fill("#m-title", "Allergy skin test")
        ins = pg.locator(".make-step input[data-k='t']")
        ins.nth(0).fill("Arm on the table"); ins.nth(1).fill("Tiny scratches with drops"); ins.nth(2).fill("Wait and do not scratch")
        pg.locator(".make-step input[data-k='min']").nth(2).fill("15")
        axe(pg, f"{name} make")
        pg.click("text=Save visit"); pg.wait_for_selector(".step")
        check(pg.locator(".step").count() == 3 and "about 15 min" in pg.text_content(".steps"), f"{name}: custom visit saved")
        pg.locator(".step:nth-child(2) .chk").click(); pg.click("text=Make my card"); pg.wait_for_selector(".carecard")
        t3 = pg.text_content(".carecard")
        check("Allergy skin test" in t3 and "Tiny scratches with drops" in t3, f"{name}: own visit and its worrying step on the card")
        pg.click(".langs button:has-text('한국어')")
        pg.goto(BASE + "#/visit/mri"); pg.wait_for_selector(".step"); junk(pg, f"{name} mri preview")
        pg.goto(BASE + "#/room/mri"); pg.wait_for_selector(".now-card"); pg.click(".stopbtn"); pg.wait_for_selector(".overlay.stop")
        check("멈춰 주세요" in pg.text_content(".overlay"), f"{name}: STOP also shown in the staff language")
        pg.click("text=I'm ready to go on")
        pg.goto(BASE); pg.wait_for_selector(".visit")
        check(pg.locator(".visit").count() == 10, f"{name}: custom visit on home")

        # display settings
        pg.click("#btn-settings"); pg.check("input[name=easy]"); pg.check("input[name=calm]"); pg.click("label:has(input[name=size][value='1.45'])")
        shot(pg, f"{name}-9-settings", full=False)
        pg.click("dialog .btn.primary")
        pg.goto(BASE + "#/visit/dental"); pg.wait_for_selector(".step")
        check("The chair leans back" in pg.text_content(".step h2") and pg.evaluate("document.documentElement.classList.contains('calm')"), f"{name}: easy read + calm")
        axe(pg, f"{name} calm+easy+large"); shot(pg, f"{name}-10-easy-calm")
        pg.click("#btn-settings"); pg.check("input[name=dark]"); pg.uncheck("input[name=calm]"); pg.click("dialog .btn.primary")
        pg.goto(BASE + "#/room/ecg"); pg.wait_for_selector(".now-card")
        axe(pg, f"{name} dark room"); shot(pg, f"{name}-11-dark-room", full=False)
        # the person's own language in the room, STOP always on screen
        pg.click("#btn-settings"); pg.click("label:has(input[name=plang][value='ko'])"); pg.click("dialog .btn.primary")
        pg.goto(BASE + "#/room/blood"); pg.wait_for_selector(".now-card")
        check("팔을 확인" in pg.text_content("#now-h") or "누구인지" in pg.text_content("#now-h"), f"{name}: Korean step title in the room")
        check("다음 단계" in pg.text_content(".staffbar") and "말 없이 대답하기" in pg.text_content(".me") and "보통" in pg.text_content(".now-card"), f"{name}: room controls in Korean")
        shot(pg, f"{name}-12-room-ko", full=False)
        off = []
        for k in range(7):
            bb = pg.locator(".stopbtn").bounding_box()
            if not (bb and bb["y"] >= 0 and bb["y"] + bb["height"] <= vh): off.append(k)
            pg.click(".staffbar .btn.primary")
        check(not off, f"{name}: STOP inside the screen at every step at the largest text (off at {off})")
        pg.goto(BASE + "#/room/vaccine"); pg.wait_for_selector(".now-card"); pg.click(".stopbtn"); pg.wait_for_selector(".overlay.stop")
        check("준비됐어요" in pg.text_content(".overlay .btn"), f"{name}: resume button in the person's language")
        check("다음 단계" not in pg.text_content(".overlay"), f"{name}: overlay sane")
        axe(pg, f"{name} stop overlay korean dark")
        pg.once("dialog", lambda d: d.accept()); pg.click("text=end the visit"); pg.wait_for_selector("#done-h")
        check("ended early by staff" in pg.text_content(".room"), f"{name}: staff can end the visit")
        pg.click("#btn-settings"); pg.click("label:has(input[name=plang][value='en'])"); pg.click("dialog .btn.primary")
        pg.goto(BASE + "#/show/%"); pg.wait_for_timeout(300)
        check("broken" in pg.text_content("h1"), f"{name}: '#/show/%' handled")
        pg.goto(BASE + "#/about"); pg.wait_for_selector("h1")
        axe(pg, f"{name} about (dark)")
        overflow = pg.evaluate("document.documentElement.scrollWidth > innerWidth + 1")
        check(not overflow, f"{name}: no sideways scroll")
        ctx.close()
    b.close()

check(not errs, f"no console errors {errs[:5]}")
check(not foreign, f"no requests to other servers {foreign[:5]}")
print("\nFAILED:" if fails else "\nALL PASSED", len(fails))
sys.exit(1 if fails else 0)
