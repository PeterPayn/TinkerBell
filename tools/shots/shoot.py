#!/usr/bin/env python3
"""Screenshot TinkerBell UI pages in headless Chrome (Chromium engine, like WebView2).

Usage: python3 -I tools/shots/shoot.py BASE_URL SCENARIOS.json OUT_DIR [NAME ...]

SCENARIOS.json:
  {"viewport": [w, h], "scale": 1,
   "shots": [{"name": "bar-empty", "path": "/bar.html", "viewport": [640, 120],
              "steps": [["type", "#line", "buy milk #home"], ["press", "Enter"]]}]}
Steps: click SEL | click-if SEL | type SEL TEXT | press KEY | hover SEL | wait MS | shot (extra frame, saved as NAME-N).
Exit code 1 if any page error was raised, so a broken UI is not a silent screenshot.
"""
import json, os, shutil, sys
from playwright.sync_api import sync_playwright


def chrome():
    for c in ("google-chrome", "chromium", "chromium-browser"):
        p = shutil.which(c)
        if p:
            return p
    return None  # fall back to Playwright's own browser, if installed


def step(page, s, out, name, n):
    op, *a = s
    if op == "click":
        page.click(a[0])
    elif op == "click-if":  # click only when the element is there (e.g. the brief prompt)
        if page.locator(a[0]).count():
            page.click(a[0])
    elif op == "type":
        page.locator(a[0]).press_sequentially(a[1])  # real key events (type-ahead works)
    elif op == "press":
        page.keyboard.press(a[0])
    elif op == "hover":
        page.hover(a[0])
    elif op == "wait":
        page.wait_for_timeout(int(a[0]))
    elif op == "shot":
        n[0] += 1
        page.screenshot(path=os.path.join(out, f"{name}-{n[0]}.png"))
    else:
        raise SystemExit(f"unknown step: {op}")


def main(base, scen_path, out, only):
    cfg = json.load(open(scen_path))
    os.makedirs(out, exist_ok=True)
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome(), args=["--no-sandbox"])
        for sh in cfg["shots"]:
            if only and sh["name"] not in only:
                continue
            w, h = sh.get("viewport", cfg.get("viewport", [1000, 700]))
            ctx = b.new_context(viewport={"width": w, "height": h},
                                device_scale_factor=sh.get("scale", cfg.get("scale", 1)),
                                color_scheme="dark")
            page = ctx.new_page()
            page.on("pageerror", lambda e, nm=sh["name"]: (print(f"PAGE ERROR [{nm}]: {e}"), errors.append(nm)))
            page.goto(base.rstrip("/") + sh["path"])
            n = [0]
            for s in sh.get("steps", []):
                step(page, s, out, sh["name"], n)
            page.screenshot(path=os.path.join(out, sh["name"] + ".png"))
            print("shot", sh["name"])
            ctx.close()
        b.close()
    return 1 if errors else 0


if __name__ == "__main__":
    if len(sys.argv) < 4:
        raise SystemExit(__doc__)
    sys.exit(main(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]))
