"""Local server that applies site/_headers (like Cloudflare Pages), to test the CSP and offline mode.
usage: python3 tools/serve.py PORT"""
import http.server, os, sys, functools
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "site")
rules, cur = [], None
for line in open(os.path.join(ROOT, "_headers")):
    if not line.strip(): continue
    if not line.startswith(" "): cur = [line.strip(), []]; rules.append(cur)
    else: cur[1].append(line.strip())
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        hdr = {}
        for pat, lines in rules:
            if pat == "/*" or pat == self.path.split("?")[0]:
                for l in lines:
                    if l.startswith("! "): hdr.pop(l[2:].strip(), None)
                    else: k, v = l.split(":", 1); hdr[k.strip()] = v.strip()
        for k, v in hdr.items(): self.send_header(k, v)
        super().end_headers()
    def log_message(self, *a):  # set H4S_LOG=1 to print each requested path (used to check that entered numbers never reach the server)
        if os.environ.get("H4S_LOG"): print(self.path, flush=True)
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), functools.partial(H, directory=ROOT)).serve_forever()
