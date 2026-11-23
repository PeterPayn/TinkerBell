"""Onboarding shots for the marketing pack, Dark and Light in one run.

PC welcome popup (API answers stubbed, no core needed):
  tinkerbell-onboarding-tour        first start: the tour, encryption line, one button
  tinkerbell-onboarding-encrypt     "But first": the three choices, Not now picked (default)
  tinkerbell-onboarding-password    "But first": Use a password picked, its small form filled
  tinkerbell-onboarding-goodbye     the panel has shrunk into the fairy (window is see-through; shown on a desktop colour)
  tinkerbell-onboarding-replay      the tour as replayed from Help (encrypted with a password)
Real dev server on a fresh database (`cargo build -p tinkerbell-devserver`):
  tinkerbell-spark-first            the plain first Spark with its empty-line hint
  tinkerbell-help-tour              TinkerBell's Help tab: "Show the welcome tour again" next to the filter
Phone (TinkerBell Pocket, real page, empty install):
  tinkerbell-phone-onboarding-welcome, tinkerbell-phone-onboarding-capture

Needs `npm run build --prefix ui` first. Usage: python3 -I tools/shots/onboarding.py [OUT_DIR] (default /tmp/out).
"""
import functools
import http.server
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

from playwright.sync_api import sync_playwright
from PIL import Image

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/out"
os.makedirs(OUT, exist_ok=True)
CHROME = "/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None
DESK = {"dark": (58, 63, 75), "light": (214, 220, 230)}  # behind the see-through goodbye shot
DEV_PORT = 8794


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(path, port):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Quiet, directory=path))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def name(base, theme):
    return os.path.join(OUT, f"{base}{'' if theme == 'dark' else '-light'}.png")


def welcome(b, theme, replay, lock):
    ctx = b.new_context(viewport={"width": 460, "height": 640}, device_scale_factor=2, color_scheme=theme)
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    answers = {
        "status": {"hotkey": "Win+Y", "theme": theme},
        "protection_info": {"protection": lock, "windows_ok": True},
        "now": 1795400000,
        "remove_plain_backups": 0,
    }
    page.route("**/api/**", lambda r: r.fulfill(status=200, content_type="application/json",
                                                 body=json.dumps(answers.get(r.request.url.rsplit("/", 1)[1]))))
    if replay:
        page.add_init_script("window.__tbReplay = true;")
    page.goto("http://127.0.0.1:8791/welcome.html")
    page.wait_for_timeout(700)
    assert page.evaluate("document.documentElement.dataset.theme") == theme
    return ctx, page, errs


def shoot_pc(b, theme):
    ctx, page, errs = welcome(b, theme, False, "off")
    page.screenshot(path=name("tinkerbell-onboarding-tour", theme))
    page.click(".w-go")
    page.wait_for_timeout(500)
    page.screenshot(path=name("tinkerbell-onboarding-encrypt", theme))
    page.click("text=Use a password")
    page.wait_for_timeout(450)
    page.fill("input[placeholder='Password']", "fairy-dust-42")
    page.fill("input[placeholder='Repeat password']", "fairy-dust-42")
    page.wait_for_timeout(300)
    page.screenshot(path=name("tinkerbell-onboarding-password", theme))
    page.click("text=Not now")
    page.wait_for_selector(".welcome.shrink", timeout=3000)
    page.wait_for_timeout(420)
    tmp = os.path.join(tempfile.gettempdir(), "tb-goodbye.png")
    page.screenshot(path=tmp, omit_background=True)
    shot = Image.open(tmp).convert("RGBA")
    desk = Image.new("RGBA", shot.size, DESK[theme] + (255,))
    Image.alpha_composite(desk, shot).convert("RGB").save(name("tinkerbell-onboarding-goodbye", theme))
    print("pc first start", theme, errs or "ok")
    ctx.close()
    ctx, page, errs = welcome(b, theme, True, "password")
    page.screenshot(path=name("tinkerbell-onboarding-replay", theme))
    print("pc replay", theme, errs or "ok")
    ctx.close()


def open_dev(page, path):
    # The dev server serves one connection at a time; a first load can hang. Try again.
    for attempt in range(4):
        try:
            page.goto(f"http://127.0.0.1:{DEV_PORT}/{path}", wait_until="domcontentloaded", timeout=20000)
            return
        except Exception:
            if attempt == 3:
                raise


def shoot_spark(b, theme):
    ctx = b.new_context(viewport={"width": 760, "height": 96}, device_scale_factor=2, color_scheme=theme)
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))

    def status(route):
        r = route.fetch()
        body = r.json()
        body["theme"] = theme
        route.fulfill(response=r, body=json.dumps(body))

    page.route("**/api/status", status)
    open_dev(page, "bar.html")
    page.wait_for_timeout(1500)
    page.screenshot(path=name("tinkerbell-spark-first", theme))
    print("spark", theme, errs or "ok")
    page.unroute_all(behavior="ignoreErrors")
    ctx.close()
    ctx = b.new_context(viewport={"width": 1100, "height": 720}, device_scale_factor=1.25, color_scheme=theme)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.route("**/api/status", status)
    open_dev(page, "main.html")
    page.wait_for_timeout(1500)
    page.get_by_role("button", name="Help", exact=True).first.click()
    page.wait_for_timeout(700)
    page.screenshot(path=name("tinkerbell-help-tour", theme))
    print("help", theme, errs or "ok")
    page.unroute_all(behavior="ignoreErrors")
    ctx.close()


def shoot_phone(b, theme):
    ctx = b.new_context(viewport={"width": 360, "height": 800}, device_scale_factor=3, color_scheme=theme,
                        is_mobile=True, has_touch=True)
    seed = {"settings": {"theme": theme}}
    ctx.add_init_script(
        f"if (!localStorage.getItem('pocketspark.v1')) localStorage.setItem('pocketspark.v1', {json.dumps(json.dumps(seed))});")
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto("http://127.0.0.1:8792/index.html")
    page.wait_for_timeout(1200)
    page.screenshot(path=name("tinkerbell-phone-onboarding-welcome", theme))
    page.tap("#tour-next")
    page.wait_for_timeout(500)
    page.screenshot(path=name("tinkerbell-phone-onboarding-capture", theme))
    print("phone", theme, errs or "ok")
    ctx.close()


serve(os.path.join(REPO, "ui", "dist"), 8791)
serve(os.path.join(REPO, "phone"), 8792)
dev = None
devserver = os.path.join(REPO, "target", "debug", "tinkerbell-devserver")
if os.path.exists(devserver):
    # A fresh, empty database, as on a real first start.
    empty = os.path.join(tempfile.mkdtemp(), "empty-seed.json")
    with open(empty, "w") as f:
        json.dump({"tags": [], "entries": []}, f)
    dev = subprocess.Popen([devserver, "--port", str(DEV_PORT), "--dist", os.path.join(REPO, "ui", "dist"),
                            "--now", "2026-01-15T09:00:00Z", "--seed", empty], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try:
            # Close the answer: the dev server serves one connection at a time.
            urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{DEV_PORT}/api/now", data=b"{}")).close()
            break
        except Exception:
            time.sleep(0.1)
    # What the welcome does when it closes on a first start: no morning brief that day.
    urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{DEV_PORT}/api/brief_answer",
                                                  data=json.dumps({"today": "2026-01-15", "answer": "not_today"}).encode(),
                                                  headers={"Content-Type": "application/json"})).close()
else:
    print("no dev server built: Spark shot skipped (cargo build -p tinkerbell-devserver)")
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        for theme in ["dark", "light"]:
            shoot_pc(b, theme)
            if dev:
                shoot_spark(b, theme)
            shoot_phone(b, theme)
        b.close()
finally:
    if dev:
        dev.terminate()
