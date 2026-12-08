"""3:2 gallery images for Devpost. usage: python e2e/gallery.py BASE_URL OUTDIR"""
import sys, os
from playwright.sync_api import sync_playwright
from PIL import Image

BASE, OUT = sys.argv[1].rstrip("/") + "/", sys.argv[2]
os.makedirs(OUT, exist_ok=True)
CHROME = os.path.expanduser("~/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome")
W, H = 1440, 960


def top(pg, sel, off=90):
    pg.evaluate("([s, o]) => window.scrollTo(0, document.querySelector(s).getBoundingClientRect().top + scrollY - o)", [sel, off])
    pg.wait_for_timeout(250)


def save(pg, name):
    pg.screenshot(path=f"{OUT}/{name}.png")


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME)
    ctx = b.new_context(viewport={"width": W, "height": H})
    ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE.rstrip("/"))
    pg = ctx.new_page()
    pg.goto(BASE); pg.wait_for_selector(".visit"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_selector(".visit")
    save(pg, "1-home")
    pg.goto(BASE + "#/visit/blood"); pg.wait_for_selector(".step")
    pg.locator(".step:nth-child(5) .chk").click(); top(pg, ".step:nth-child(4)")
    save(pg, "2-preview")
    pg.click("text=Make my card"); pg.wait_for_selector(".groups"); pg.fill("#c-name", "Sam")
    for t in ["Tell me before you touch me", "Give me time to answer", "Count down 3-2-1 first", "Don't show me the needle", "If I raise my hand, pause"]:
        pg.click(f"label.opt:has-text(\"{t}\")")
    pg.select_option("#c-signal", "button")
    pg.fill("#c-note", "I rock a little when nervous. It helps me stay still for the needle.")
    pg.click(".langs button:has-text('Español')"); top(pg, ".sticky", 80)
    save(pg, "3-card")
    pg.click("text=Copy link"); pg.wait_for_timeout(200); link = pg.evaluate("navigator.clipboard.readText()")
    c2 = b.new_context(viewport={"width": W, "height": H}); p2 = c2.new_page(); p2.goto(link); p2.wait_for_selector(".carecard")
    p2.click(".langs button:has-text('한국어')"); p2.wait_for_timeout(200)
    save(p2, "4-staff"); c2.close()
    pg.goto(BASE + "#/room/blood"); pg.wait_for_selector(".now-card")
    for _ in range(4): pg.click(".staffbar .btn.primary")
    save(pg, "5-room")
    pg.click(".stopbtn"); pg.wait_for_selector(".overlay.stop"); save(pg, "6-stop")
    pg.click("text=I'm ready to go on")
    pg.evaluate("localStorage.setItem('headsup.prefs', JSON.stringify({plang:'ko', size:'1', calm:true}))")
    pg.goto(BASE + "#/room/mri"); pg.reload(); pg.wait_for_selector(".now-card")
    for _ in range(5): pg.click(".staffbar .btn.primary")
    save(pg, "7-room-korean-calm")
    pg.evaluate("localStorage.setItem('headsup.prefs', JSON.stringify({plang:'en', size:'1.45', dark:true, easy:true}))")
    pg.goto(BASE + "#/visit/cervical"); pg.reload(); pg.wait_for_selector(".step"); top(pg, ".step:nth-child(3)")
    save(pg, "8-cervical-dark-large-easy")
    b.close()

for f in sorted(os.listdir(OUT)):
    if f.endswith(".png"):
        Image.open(f"{OUT}/{f}").convert("RGB").save(f"{OUT}/{f[:-4]}.jpg", quality=90)
print("ok", sorted(x for x in os.listdir(OUT) if x.endswith(".jpg")))
