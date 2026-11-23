"""Onboarding shots for the marketing pack: the PC welcome popup (first-start tour, then the optional
encryption question; the tour as replayed from Help) and the phone welcome tour, Dark and Light. Needs `npm run build --prefix ui` first.
Usage: python3 -I tools/shots/onboarding.py [OUT_DIR] (default /tmp/out). API answers are stubbed; no core runs."""
import json, os, sys, threading, http.server, functools
from playwright.sync_api import sync_playwright
REPO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/out"
os.makedirs(OUT, exist_ok=True)
CHROME = "/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
def serve(path, port):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Quiet, directory=path))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv
serve(os.path.join(REPO, "ui", "dist"), 8791)
serve(os.path.join(REPO, "phone"), 8792)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
    for theme in ["dark", "light"]:
        for name, replay, lock in [("tour", False, "off"), ("replay", True, "password")]:
            ctx = b.new_context(viewport={"width": 460, "height": 640}, device_scale_factor=2, color_scheme=theme)
            page = ctx.new_page()
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)))
            answers = {"status": {"hotkey": "Win+Y", "theme": theme}, "protection_info": {"protection": lock, "windows_ok": True}}
            page.route("**/api/**", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(answers.get(r.request.url.rsplit("/", 1)[1]))))
            if replay:
                page.add_init_script("window.__tbReplay = true;")
            page.goto("http://127.0.0.1:8791/welcome.html")
            page.wait_for_timeout(700)
            assert page.evaluate("document.documentElement.dataset.theme") == theme
            suffix = "" if theme == "dark" else "-light"
            page.screenshot(path=f"{OUT}/tinkerbell-onboarding-{name}{suffix}.png")
            if not replay:
                page.click(".w-go")
                page.wait_for_timeout(500)
                page.screenshot(path=f"{OUT}/tinkerbell-onboarding-encrypt{suffix}.png")
            print("pc", name, theme, errs or "ok")
            ctx.close()
    for theme in ["dark", "light"]:
        ctx = b.new_context(viewport={"width": 360, "height": 800}, device_scale_factor=3, color_scheme=theme, is_mobile=True, has_touch=True)
        seed = {"settings": {"theme": theme}}
        ctx.add_init_script(f"if (!localStorage.getItem('pocketspark.v1')) localStorage.setItem('pocketspark.v1', {json.dumps(json.dumps(seed))});")
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto("http://127.0.0.1:8792/index.html")
        page.wait_for_timeout(1200)
        sfx = "" if theme == "dark" else "-light"
        page.screenshot(path=f"{OUT}/tinkerbell-phone-onboarding-welcome{sfx}.png")
        page.tap("#tour-next"); page.wait_for_timeout(500)
        page.screenshot(path=f"{OUT}/tinkerbell-phone-onboarding-capture{sfx}.png")
        print("phone", theme, errs or "ok")
        ctx.close()
    b.close()
