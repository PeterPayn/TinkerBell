#!/usr/bin/env python3
"""Run the TinkerBell Pocket usage scenarios in headless Chrome, as a phone, and print ease-of-use numbers.

Usage: python3 -I tools/phone/scenarios.py [OUT_DIR]        (default OUT_DIR /tmp/ps-scenarios; `make phone-scenarios`)

Scenarios (the spirit is in docs/recipes/usage-scenarios.md):
  S1 Brain dump: a person empties their head into the phone, about 18 lines, tags and people only where they come to mind.
  S2 In the store: the same list, one tag at a time: shop now, tick off, add one more, then party, then a person.
Output: PASS/FAIL checks (the app does what the scenario needs), METRICS (taps, keystrokes, rows in view),
and CHECK lines (things to turn into numbered ease-of-use suggestions). Exit code 1 if a check fails or the page raises an error.
Real touch input, real typing. Camera, vibration and the real keyboard height cannot be driven here.
"""
import datetime, functools, http.server, json, os, re, shutil, sys, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "phone")
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/ps-scenarios"
KEY = "pocketspark.v1"
SETTINGS = {"theme": "dark", "celebrate": True, "vibrate": False, "start": "open", "hinted": True, "toured": True}
PC_TAGS = [("work", "#62B8E8"), ("home", "#80C896"), ("shopping", "#FFC94D"), ("errands", "#F2A66F"), ("ideas", "#B79CF2"),
           ("team-meeting", "#E986B1"), ("spec", "#92A6FF"), ("travel", "#65D1C1")]
PC_PEOPLE = ["anna", "ben", "thor"]

# (text, names that should be on for this line: "#tag", "+person" or "★"). Extra words are typed in the text itself.
BRAIN_DUMP = [
    ("Milk, eggs, butter", ["#shopping"]),
    ("Bread and cheese for Sunday brunch", ["#shopping"]),
    ("Sparkling water and wine #party", ["#shopping"]),
    ("Candles and napkins", ["#shopping", "#party"]),
    ("Pick up the birthday cake at Rosenthal bakery #due:sat", ["★", "#party"]),
    ("Call Anna about the playlist +anna", ["#party"]),
    ("Ask Ben to bring folding chairs +ben", ["#party"]),
    ("Ask Thor to bring his speaker +thor", ["#party"]),
    ("Balloons and a banner", ["#party"]),
    ("Card for Mia +mia", ["#party"]),
    ("Clean the flat before guests", ["#home"]),
    ("Water the plants", ["#home"]),
    ("Laundry", ["#home"]),
    ("Return the Amazon parcel #errands", []),
    ("Book a table for Sunday lunch with +mom and +dad #family", []),
    ("Lend Thor the camping stove +thor", []),
    ("Look into new running shoes", []),
    ("Charge the power bank", []),
]

failures, errors, flags, metrics = [], [], [], {}


def check(name, ok, extra=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{extra}]" if extra and not ok else ""))
    if not ok:
        failures.append(name)


def state(page):
    # Existing interaction assertions use the old screen/QR view; persistence
    # itself is schema 2 and is checked independently by tools/tasks.test.mjs.
    return page.evaluate("""async () => {
      const saved = JSON.parse(localStorage.getItem('pocketspark.v1'));
      if (saved.schemaVersion !== 2) return saved;
      const { taskViews } = await import('./task-views.js');
      const view = taskViews(saved);
      return { ...saved, lines: view.lines.map((l) => ({ ...l })),
        dropped: view.dropped.map((l) => ({ ...l })),
        laptop: { ...view.laptop, entries: view.laptop.entries.map((e) => ({ ...e })) },
        notes: Object.fromEntries(saved.tasks.filter((t) => t.description).map((t) =>
          [(t.origin === 'phone' ? 'own:' : 'laptop:') + t.id, t.description])) };
    }""")


def shot(page, name):
    os.makedirs(OUT, exist_ok=True)
    page.screenshot(path=os.path.join(OUT, name + ".png"))


def rows(page):
    return page.eval_on_selector_all("#list li", "els => els.filter(e => !e.classList.contains('leaving')).map(e => e.querySelector('.text').innerText.replace(/\\s+/g,' ').trim())")


def rows_in_view(page):
    return page.evaluate("""() => { const l = document.querySelector('#list'), r = l.parentElement.getBoundingClientRect();
      return [...l.children].filter(li => { const b = li.getBoundingClientRect(); return b.top >= r.top - 1 && b.bottom <= r.bottom + 1; }).length; }""")


def seed():
    # Today's brief counts as answered, or "Brief now?" covers the list from 5:00 on.
    return {"briefPrompt": {"day": datetime.date.today().isoformat()}, "settings": SETTINGS, "notes": {}, "sent": [], "sentDone": [], "sentMarks": [], "dropped": [], "lines": [],
            "laptop": {"tags": [{"name": n, "color": c} for n, c in PC_TAGS], "persons": [{"name": n, "color": "#B79CF2"} for n in PC_PEOPLE], "entries": []}}


def open_page(browser, base, data=None):
    ctx = browser.new_context(viewport={"width": 360, "height": 800}, device_scale_factor=2, has_touch=True, is_mobile=True, color_scheme="dark")
    ctx.add_init_script(f"if (!localStorage.getItem('{KEY}')) localStorage.setItem('{KEY}', {json.dumps(json.dumps(data or seed()))});")
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base)
    page.wait_for_timeout(500)
    return ctx, page


def brain_dump(page):
    taps = keys = extra_adds = 0
    leaks = []
    page.click("#field"); taps += 1
    page.wait_for_timeout(500)
    shot(page, "s1-00-sheet-open")
    for i, (text, want) in enumerate(BRAIN_DUMP, 1):
        on = page.eval_on_selector_all("#c-active .cchip", "els => els.map(e => e.textContent)")
        marks = {w[1:] if w[0] in "#+" else w for w in want}
        # switch off what should not be on, switch on what should (tags and people are plain names in the chips)
        for x in on:
            if x not in marks and not x.startswith("Due"):
                page.locator("#c-active .cchip", has_text=x).first.click(); taps += 1; page.wait_for_timeout(300)
        for w in want:
            name = w[1:] if w[0] in "#+" else w
            if name in on:
                continue
            loc = page.locator("#c-scroll .cchip", has_text=name).first
            if loc.count():
                loc.click(); taps += 1; page.wait_for_timeout(300)
            else:  # the chip does not exist yet: a person types the word
                text = f"{text} {w}"
        page.keyboard.type(text); keys += len(text)
        if i in (5, 10):
            shot(page, f"s1-{i:02d}-before-add")
        page.click("#save"); taps += 1; page.wait_for_timeout(1300)
        if page.input_value("#field"):  # a brand-new word only finished; a second tap saves
            extra_adds += 1
            page.click("#save"); taps += 1; page.wait_for_timeout(1300)
    saved = [l["text"] for l in state(page)["lines"]]
    for (text, want), got in zip(BRAIN_DUMP, saved):
        wanted = {w.lower() for w in want if w != "★"} | ({"#important"} if "★" in want else set()) | {f"#{m.lower()}" for m in re.findall(r"#([^\s#+:]+)", text)} | {f"+{m.lower()}" for m in re.findall(r"\+([^\s#+]+)", text)}
        have = {f"#{m.lower()}" for m in re.findall(r"(?:^|\s)#([^\s#+:]+)", got)} | {f"+{m.lower()}" for m in re.findall(r"(?:^|\s)\+([^\s#+]+)", got)}
        if have != wanted:
            leaks.append((text, sorted(have ^ wanted)))
    n = len(BRAIN_DUMP)
    check(f"S1: all {n} lines were saved", len(saved) == n, str(len(saved)))
    check("S1: each line carries exactly the tags and people the person meant", not leaks, str(leaks[:3]))
    check("S1: the cake line is important and has a due day", any("Rosenthal" in t and "#important" in t and "#due:" in t for t in saved))
    metrics["S1 lines"] = n
    metrics["S1 taps (chips + Add)"] = taps
    metrics["S1 taps per line"] = round(taps / n, 1)
    metrics["S1 keystrokes per line"] = round(keys / n)
    metrics["S1 Add taps that only finished a new word"] = extra_adds
    metrics["S1 rows in view with the sheet open"] = rows_in_view(page)
    if extra_adds:
        flags.append(f"Add needed a second tap on {extra_adds} of {n} lines (a new #tag or +person at the end of the line only finishes the word).")
    if leaks:
        flags.append(f"{len(leaks)} line(s) carried a wrong tag or person: {leaks[:2]}")
    if taps / n > 2.5:
        flags.append(f"{round(taps / n, 1)} taps per line is high; look at which chips had to be switched on and off.")
    return saved


def in_store(browser, base, data):
    ctx, page = open_page(browser, base, data)
    open_lines = [l["text"] for l in state(page)["lines"]]
    check("S2: every line is open after the restart", len(rows(page)) == len(open_lines), f"{len(rows(page))} of {len(open_lines)}")
    top = page.evaluate("document.querySelector('#list').getBoundingClientRect().top")
    metrics["S2 space above the list (CSS px)"] = round(top)
    metrics["S2 rows in view, all tasks"] = rows_in_view(page)
    shot(page, "s2-00-all")
    want = lambda tok: [t for t in open_lines if tok.lower() in [w.lower() for w in t.split()]]

    taps = 0
    page.locator("#scope .cchip", has_text="shopping").first.click(); taps += 1
    page.wait_for_timeout(500)
    shopping = want("#shopping")
    got = rows(page)
    check("S2: one tap on shopping shows only the shopping tasks", len(got) == len(shopping) and all(any(w in g for w in t.split()[:2]) for g, t in zip(sorted(got), sorted(shopping))), str(got))
    metrics["S2 taps to see what to shop"] = taps
    metrics["S2 rows in view, shopping"] = rows_in_view(page)
    shot(page, "s2-01-shopping")

    # shop: tick two items off (swipe right); a ticked row leaves the open view after a moment
    for _ in range(2):
        box = page.locator("#list li:not(.leaving) .text").first.bounding_box()
        x, y = box["x"] + box["width"] * 0.5, box["y"] + box["height"] / 2
        page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + 140, y, steps=10); page.mouse.up()
        page.wait_for_timeout(2300)
    left = rows(page)
    check("S2: two ticked items left the shopping view", len(left) == len(shopping) - 2, f"{len(left)} of {len(shopping)}")

    # one more item thought of in the store: typed while the shopping view is on
    page.click("#field"); page.wait_for_timeout(450)
    page.keyboard.type("Oat milk")
    page.click("#save"); page.wait_for_timeout(1300)
    newest = state(page)["lines"][-1]["text"]
    check("S2: a line added in the shopping view carries #shopping and shows in it", "#shopping" in newest and any("Oat milk" in r for r in rows(page)), newest)
    page.mouse.click(180, 56); page.wait_for_timeout(500)  # a tap outside the footer folds the sheet down
    page.locator("#scope .cchip", has_text="shopping").first.scroll_into_view_if_needed()

    # end of the store: the party tag, then Thor
    page.locator("#scope .cchip", has_text="party").first.click(); taps = 1
    page.wait_for_timeout(500)
    party = [t for t in state(page)["lines"] if "#party" in t["text"].lower().split() and not t.get("done")]
    check("S2: one tap on party shows the open party tasks", len(rows(page)) == len(party), f"{len(rows(page))} vs {len(party)}")
    metrics["S2 taps from shopping to party"] = taps
    shot(page, "s2-02-party")
    page.locator("#scope .cchip.person", has_text="thor").first.click()
    page.wait_for_timeout(500)
    thor = [t for t in state(page)["lines"] if "+thor" in t["text"].lower().split() and not t.get("done")]
    check("S2: one tap on thor shows the open tasks about Thor", len(rows(page)) == len(thor) == 2, f"{len(rows(page))} vs {len(thor)}")
    metrics["S2 taps from party to thor"] = 1
    shot(page, "s2-03-thor")
    page.locator("#scope .cchip.all").click(); page.wait_for_timeout(500)
    check("S2: All brings every open task back", len(rows(page)) == len([l for l in state(page)["lines"] if not l.get("done")]))
    scroll_state = page.evaluate("(() => { const r = document.getElementById('scope'); return r.scrollWidth > r.clientWidth + 2; })()")
    metrics["S2 scope row needs sideways scrolling"] = scroll_state
    if top > 170:
        flags.append(f"{round(top)} CSS px sit above the first row before any task shows; the list gets {metrics['S2 rows in view, all tasks']} rows in view.")
    if metrics["S2 rows in view, shopping"] < min(4, len(shopping)):
        flags.append("Fewer than 4 shopping rows are in view without scrolling.")
    if scroll_state:
        flags.append("The scope row scrolls sideways: check the tag the person needs is near the left (it is ordered by open count).")
    ctx.close()


def main():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}/index.html"
    chrome = next((shutil.which(c) for c in ("google-chrome", "chromium", "chromium-browser") if shutil.which(c)), None)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"])
        ctx, page = open_page(b, base)
        brain_dump(page)
        shot(page, "s1-99-after")
        data = state(page)
        ctx.close()
        in_store(b, base, data)
        b.close()
    srv.shutdown()
    print("\nMETRICS")
    for k, v in metrics.items():
        print(f"  {k}: {v}")
    print("\nCHECK (turn these into numbered suggestions, each with a default)")
    for f in flags or ["nothing flagged"]:
        print("  - " + f)
    for e in errors:
        print("PAGE ERROR", e)
    print(f"\n{len(failures)} failed, {len(errors)} page errors. Screenshots: {OUT}")
    sys.exit(1 if failures or errors else 0)


main()
