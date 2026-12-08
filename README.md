# HeadsUp

**Know every step of a medical visit before it happens.**

Live: https://headsup-visit.pages.dev

HeadsUp is a free web app for people who find medical visits hard: autistic people, people with a learning disability, people with anxiety or a fear of needles, Deaf people, and the carers and staff who support them.

1. **Preview** - eight visits (blood test, vaccine, ECG, blood pressure, chest X-ray, dental check-up, MRI scan, cervical screening) broken into steps. For each step: what the staff member does, what you will see, hear and feel, and how long it usually lasts. Tick the steps that worry you. Or write your own visit.
2. **Care card** - choose what helps you (24 options such as "tell me before you touch me", "count down 3-2-1", "don't show me the needle"). The card is shown to staff in English, Spanish or Korean, with the steps you are worried about. Share it by QR code or link, or print it.
3. **In the room** - one step at a time with what comes next and a timer, with step names, feelings and buttons in English, Spanish or Korean. STOP and "wait a moment" stay pinned on screen. They ask staff to stop as soon as it is safe, and they pause the steps until the person presses "I'm ready" (staff can end the visit if the person cannot respond). Pain 0-10, yes, no and "say again" buttons are there for when talking is hard.

## Privacy
No accounts, no analytics, no cookies, no backend. Data stays in `localStorage`. A shared card is encoded inside the URL fragment (`#/show/...`), which browsers never send to the web server. A chat or email app used to send the link can still see it, so showing the QR code in person is the most private option. A strict Content-Security-Policy blocks all third-party requests. Works offline (service worker).

## Accessibility
Atkinson Hyperlegible font, three text sizes, easy-read mode, calm colours, dark mode, no-motion switch, read aloud (Web Speech API), full keyboard use (Esc = STOP in the room), screen-reader announcements, main buttons 52-92 px tall, all other buttons and controls at least 44 px. Every page is scanned with axe-core (WCAG 2.2 AA + best practice) in the end-to-end test, in light, calm, dark and large-text modes, on desktop and phone.

## Run it
```
python3 tools/serve.py 8961        # http://127.0.0.1:8961
npm test                            # unit tests (Node 20+)
npm i && python3 e2e/smoke.py http://127.0.0.1:8961 /tmp/shots   # Playwright + axe-core
```
Plain HTML, CSS and JavaScript modules. No build step. Vendored: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT), Atkinson Hyperlegible (OFL 1.1).

## Limits
HeadsUp does not give medical advice. Clinics differ, so the steps are typical, not exact. It has not yet been tested with patients or clinicians; the content follows public patient information (NHS, CDC, AHA) and is open to correction.

Made by a biomedical engineering student at Yonsei University. MIT licence.
