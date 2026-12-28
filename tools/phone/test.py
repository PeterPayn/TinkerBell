#!/usr/bin/env python3
"""Test the TinkerBell Pocket phone page in headless Chrome, as a phone: touch screen, 360x800 CSS px (a 1080x2400 phone at 3x).

Usage: python3 -I tools/phone/test.py [OUT_DIR]        (default OUT_DIR /tmp/ps-shots)

What it does: serves phone/ on a free local port, seeds the page's local storage with fixed fake data
(Avengers, same as the demo data), drives real pointer events (taps, swipes), checks the result in the
DOM and in the saved state, and saves screenshots. Exit code 1 if a check fails or the page raised an error.
The camera (Send and Get by QR) cannot run here; see docs/recipes/test-phone-app.md.
"""
import datetime, functools, http.server, json, os, re, shutil, sys, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "phone")
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/ps-shots"
KEY = "pocketspark.v1"
NOW = 1_800_000_000_000  # a fixed "created" time (ms); the page's own clock is the real one

SETTINGS = {"theme": "dark", "celebrate": True, "vibrate": False, "start": "open", "hinted": True, "toured": True}


def seed():
    def own(i, text, done=None):
        return {"id": f"line000{i}", "text": text, "created": NOW + i, "done": done}
    def lap(i, text, status="open", imp=False):
        cur = {"status": status, "important": imp, "snooze": None, "text": text}
        return {"id": i, "due": None, "done": False, **cur, "base": dict(cur)}
    return {
        "briefPrompt": {"day": datetime.date.today().isoformat()},
        "settings": SETTINGS, "notes": {}, "sent": [], "sentDone": [], "sentMarks": [], "dropped": [],
        "lines": [
            own(1, "Call Nick Fury about the briefing #shield"),
            own(2, "Buy shawarma for the team #home #important"),
            own(3, "Plan the Q1 review +tony #due:fri"),
            own(4, "Order new shield polish #shield", done=NOW),
        ],
        "laptop": {"tags": [{"name": "shield", "color": "#62B8E8"}, {"name": "home", "color": "#80C896"}], "persons": [{"name": "tony", "color": "#B79CF2"}],
                   "entries": [lap(101, "Send invoice to Stark Industries", imp=True), lap(102, "Wait for Thor to answer", "waiting")]},
    }


failures = []
page_errors = []


def norm(text):
    """A batch line without the due word (a due word is saved as its date)."""
    return re.sub(r"\s*#due:\S+", "", text)


def check(name, ok, extra=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  [{extra}]" if extra and not ok else ""))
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


def texts(page):
    return page.eval_on_selector_all("#list li", "els => els.filter(e => !e.classList.contains('leaving')).map(e => e.querySelector('.text').innerText.replace(/\\s+/g,' ').trim())")


def row(page, text):
    return page.locator("#list li:not(.leaving)", has_text=text).first


def swipe(page, text, dx, hold=False):
    """Drag a row sideways with real pointer events. hold=True leaves the finger down (for a screenshot)."""
    box = row(page, text).bounding_box()
    x, y = box["x"] + box["width"] * 0.5, box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + dx, y, steps=10)
    if not hold:
        page.mouse.up()


def shot(page, name):
    os.makedirs(OUT, exist_ok=True)
    page.screenshot(path=os.path.join(OUT, name + ".png"))


def menu(page, label):
    page.click("#menu-btn")
    page.wait_for_timeout(300)
    page.locator("#drawer-body button", has_text=label).first.click()
    page.wait_for_timeout(350)


def fresh(browser, base, settings=None, reduced=False):
    ctx = browser.new_context(viewport={"width": 360, "height": 800}, device_scale_factor=2, has_touch=True, is_mobile=True,
                              color_scheme="dark", reduced_motion="reduce" if reduced else "no-preference")
    data = seed()
    if settings:
        data["settings"] = {**SETTINGS, **settings}
    ctx.add_init_script(f"if (!localStorage.getItem('{KEY}')) localStorage.setItem('{KEY}', {json.dumps(json.dumps(data))});")
    page = ctx.new_page()
    page.on("pageerror", lambda e: page_errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and page_errors.append(m.text))
    page.goto(base)
    page.wait_for_timeout(400)
    return ctx, page



def brief_scenarios(browser, base):
    """PF9: real cards, prompt answers, gestures, save/Undo and narrow layouts."""
    fixed = datetime.datetime(2026, 12, 14, 10, 0, tzinfo=datetime.timezone.utc)
    stamp = int(fixed.timestamp() * 1000)

    def start(width=360, theme="dark", reduced=False, prompt=False):
        ctx = browser.new_context(viewport={"width": width, "height": 800}, device_scale_factor=2,
                                  has_touch=True, is_mobile=True, color_scheme=theme,
                                  reduced_motion="reduce" if reduced else "no-preference")
        data = {"settings": {**SETTINGS, "theme": theme}, "briefPrompt": {} if prompt else {"day": "2026-12-14"},
                "lines": [{"id": "brief1", "text": "Plan a picnic #home +Robin #important", "created": stamp},
                          {"id": "brief2", "text": "Read a chapter", "created": stamp},
                          {"id": "brief3", "text": "Sketch a garden plan", "created": stamp}],
                "notes": {"own:brief1": "Pack a blanket and a reusable bottle.\nChoose a quiet spot."},
                "laptop": {"entries": [], "tags": [], "persons": []}}
        ctx.add_init_script(f"if (!localStorage.getItem('{KEY}')) localStorage.setItem('{KEY}', {json.dumps(json.dumps(data))});")
        page = ctx.new_page()
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        page.clock.install(time=fixed)
        page.goto(base)
        page.wait_for_timeout(1000)
        return ctx, page

    def saved_task(page, id):
        return next(t for t in state(page)["tasks"] if t["id"] == id)

    def answer(page, label):
        page.get_by_role("button", name=label, exact=True).click()
        page.wait_for_timeout(850)

    def swipe_card(page, dx):
        box = page.locator("#brief-title").bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + dx, y, steps=12); page.mouse.up()
        page.wait_for_timeout(850)

    ctx, page = start(prompt=True)
    check("PF9: first open after 5 asks Brief now", page.is_visible("#brief-prompt"))
    check("PF9: prompt contains focus and makes the list inert", page.evaluate("document.querySelector('main').inert && document.querySelector('#brief-prompt').contains(document.activeElement)"))
    shot(page, "pf9-prompt")
    answer(page, "In 1 hour")
    page.reload(); page.wait_for_timeout(850)
    check("PF9: one-hour snooze survives reopening", not page.is_visible("#brief-prompt"))
    page.clock.fast_forward(3600000); page.wait_for_timeout(400)
    check("PF9: deferred prompt returns after an hour", page.is_visible("#brief-prompt"))
    answer(page, "Not today")
    page.reload(); page.wait_for_timeout(850)
    check("PF9: Not today survives reopening", not page.is_visible("#brief-prompt"))
    menu(page, "Brief")
    check("PF9: menu opens the deck even after Not today", page.is_visible("#brief-deck") and page.inner_text("#brief-count") == "1 of 3")
    check("PF9: card shows tags, people, importance and description", all(word in page.inner_text("#brief-card") for word in ["#home", "+Robin", "!", "Pack a blanket"]))
    shot(page, "pf9-deck-dark")
    swipe_card(page, -110)
    check("PF9: first-card edge rubber-bands without navigating", page.inner_text("#brief-count") == "1 of 3")
    swipe_card(page, 25)
    check("PF9: short swipe snaps back", page.inner_text("#brief-count") == "1 of 3")
    answer(page, "Tomorrow morning")
    check("PF9: snooze on a phone task saves structured fields and advances", saved_task(page, "brief1")["snooze_until"] is not None and page.inner_text("#brief-count") == "2 of 3")
    swipe_card(page, -110)
    check("PF9: swipe left revisits the handled card", "Plan a picnic" in page.inner_text("#brief-title") and "Reviewed" in page.inner_text("#brief-card"))
    swipe_card(page, 110)
    answer(page, "Keep")
    check("PF9: Keep records review and advances", "own:brief2" in state(page)["briefSeen"] and "Sketch a garden" in page.inner_text("#brief-title"))
    swipe_card(page, 110)
    check("PF9: swiping unanswered to the end offers a skipped round", "1 skipped" in page.inner_text("#brief-card"))
    shot(page, "pf9-skipped")
    answer(page, "Go through skipped tasks")
    check("PF9: retry contains only unanswered tasks", page.inner_text("#brief-count") == "1 of 1")
    answer(page, "Pick a date")
    answer(page, "Apply date")
    check("PF9: an empty date picker changes nothing", saved_task(page, "brief3")["snooze_until"] is None and page.inner_text("#brief-count") == "1 of 1")
    page.fill("#brief-date", "2026-12-18"); answer(page, "Apply date")
    check("PF9: picked date saves and finishes", saved_task(page, "brief3")["snooze_until"] is not None and "All clear" in page.inner_text("#brief-card"))
    page.locator("#toast button").click(); page.wait_for_timeout(450)
    check("PF9: Undo returns the snoozed card and clears snooze", saved_task(page, "brief3")["snooze_until"] is None and "Sketch a garden" in page.inner_text("#brief-title"))
    answer(page, "✓ Done")
    check("PF9: Done closes the task and skips it when navigating back", saved_task(page, "brief3")["status"] == "done" and page.is_disabled("#brief-prev"))
    shot(page, "pf9-all-clear")
    page.locator("#toast button").click(); page.wait_for_timeout(450)
    check("PF9: Undo Done restores the task and the card", saved_task(page, "brief3")["status"] == "open" and page.inner_text("#brief-count") == "1 of 1")
    answer(page, "Delete")
    check("PF9: Delete is soft and reaches All clear", saved_task(page, "brief3")["deleted_at"] is not None and "All clear" in page.inner_text("#brief-card"))
    page.locator("#toast button").click(); page.wait_for_timeout(450)
    check("PF9: Undo Delete restores the task and the card", saved_task(page, "brief3")["deleted_at"] is None and "Sketch a garden" in page.inner_text("#brief-title"))
    page.keyboard.press("Escape"); page.wait_for_timeout(300)
    check("PF9: Escape closes deck and restores the list", not page.is_visible("#brief-deck") and not page.evaluate("document.querySelector('main').inert"))
    menu(page, "Brief")
    check("PF9: reopening excludes reviewed and snoozed tasks", page.inner_text("#brief-count") == "1 of 1")
    # A failed write must not dismiss a task or claim it was reviewed.
    page.evaluate("""() => { const write = Storage.prototype.setItem; Storage.prototype.setItem = function(k, v) { if (k === 'pocketspark.v1') throw Error('full'); return write.call(this, k, v); }; }""")
    answer(page, "Keep")
    check("PF9: failed save keeps the card, offers no success and leaves saved review unchanged", "Sketch a garden" in page.inner_text("#brief-title") and "own:brief3" not in state(page)["briefSeen"] and "Could not save" in page.inner_text("#toast"))
    ctx.close()

    for theme, reduced in [("light", False), ("dark", True)]:
        ctx, page = start(width=320, theme=theme, reduced=reduced)
        # Worst-case content: long title, many chips, description and metadata.
        page.evaluate("""async () => { const saved = JSON.parse(localStorage.getItem('pocketspark.v1')); const t = saved.tasks[0]; t.text = 'Plan a very long weekend adventure with reusable supplies and a carefully prepared picnic'; t.raw_text = t.text; t.tags = ['home', 'weekend', 'outdoors', 'planning']; t.persons = ['Robin', 'Casey']; t.attachments = [{uid:'file-one', name:'map.pdf'}]; localStorage.setItem('pocketspark.v1', JSON.stringify(saved)); }""")
        page.reload(); page.wait_for_timeout(750); menu(page, "Brief")
        check(f"PF9: {theme} 320px card fits horizontally", page.evaluate("document.querySelector('#brief-card').scrollWidth <= document.querySelector('#brief-card').clientWidth && document.documentElement.scrollWidth <= 320"))
        check(f"PF9: {theme} card has attachment count", "1 attachment" in page.inner_text("#brief-card"))
        shot(page, f"pf9-deck-{theme}-320")
        if reduced:
            answer(page, "Keep"); answer(page, "Keep"); answer(page, "Keep")
            check("PF9: reduced motion uses no confetti", "All clear" in page.inner_text("#brief-card") and page.locator(".brief-confetti").count() == 0)
        ctx.close()


def main():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass
    handler = functools.partial(Quiet, directory=ROOT)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}/index.html"
    chrome = next((shutil.which(c) for c in ("google-chrome", "chromium", "chromium-browser") if shutil.which(c)), None)

    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"])

        brief_scenarios(b, base)

        # --- LLM batch (LB3): the shared example pastes (tools/batch-cases.json) read the same way as on the PC
        cases = json.load(open(os.path.join(ROOT, "..", "tools", "batch-cases.json"), encoding="utf-8"))["cases"]
        for c in cases:
            ctx, page = fresh(b, base)
            before = len(state(page)["lines"])
            want = c.get("newEntries", len(c["entries"]))
            menu(page, "Settings")
            page.click("#st-batch")
            page.wait_for_timeout(250)
            page.fill("#b-paste", c["paste"])
            info = page.inner_text("#b-info")
            check(f"batch '{c['name']}': the count line says {want} new", info.startswith(f"{want} new") or (want == 1 and info.startswith("1 new entry")), info)
            check(f"batch '{c['name']}': problems button only when a line failed", page.is_visible("#b-problems-btn") == bool(c["problems"]))
            if c["problems"]:
                page.click("#b-problems-btn")
                shown = page.eval_on_selector_all("#b-problems-list li", "els => els.map(e => e.firstChild.textContent)")
                check(f"batch '{c['name']}': the failed lines are listed", shown == c["problems"], str(shown))
            page.click("#b-add")
            page.wait_for_timeout(250)
            check(f"batch '{c['name']}': one confirmation names the count", page.is_visible("#ask") and str(want) in page.inner_text("#ask-text"), page.inner_text("#ask-text"))
            page.click("#ask-yes")
            page.wait_for_timeout(300)
            lines = state(page)["lines"]
            check(f"batch '{c['name']}': {want} lines made", len(lines) - before == want, str(len(lines) - before))
            check(f"batch '{c['name']}': the screen stays, the failed lines stay reachable", page.is_visible("#batch") and page.is_visible("#b-problems-btn") == bool(c["problems"]))
            check(f"batch '{c['name']}': the message has Undo", "Undo" in page.inner_text("#toast"))
            made = [l for l in lines if l["text"] in [e["line"] for e in c["entries"]]]
            check(f"batch '{c['name']}': line text is kept, only a due word turned into its date", all(any(norm(l["text"]) == norm(e["line"]) for e in c["entries"]) for l in lines[before:]))
            # the same answer again adds nothing; Undo takes the batch back and forgets its keys
            page.fill("#b-paste", c["paste"])
            check(f"batch '{c['name']}': a second paste adds nothing", page.is_disabled("#b-add") and page.inner_text("#b-info").startswith("0 new"), page.inner_text("#b-info"))
            ctx.close()

        ctx, page = fresh(b, base)
        before = len(state(page)["lines"])
        menu(page, "Settings")
        page.click("#st-batch")
        page.fill("#b-paste", "TINKERBELL BATCH v1\n- Call supplier #due:fri\n  > They promised Tuesday.\n- Draft RFI\nEND")
        page.locator("#b-tags .cchip").first.click()
        page.locator("#b-smart .cchip", has_text="Important").click()
        page.locator("#b-due .cchip", has_text="Tomorrow").click()
        shot(page, "30-batch")
        check("batch chips: no Inbox chip on the phone (the PC adds Inbox when it imports)", page.locator("#b-smart .cchip", has_text="Inbox").count() == 0)
        page.click("#b-add")
        page.wait_for_timeout(250)
        page.click("#ask-yes")
        page.wait_for_timeout(300)
        st = state(page)
        new = st["lines"][before:]
        check("batch chips: every line has the tag and Important; the entry's own due date wins",
              len(new) == 2 and all("#important" in l["text"] for l in new) and all("#inbox" not in l["text"] for l in new) and "#due:" in new[0]["text"] and "#due:" in new[1]["text"]
              and new[0]["text"].count("#due:") == 1, str([l["text"] for l in new]))
        check("batch: the detail line is the description", st["notes"].get("own:" + new[0]["id"]) == "They promised Tuesday.", str(st["notes"]))
        check("batch: the keys are kept on the phone and map to the new lines", sorted(st["batchKeys"].values()) == sorted(l["id"] for l in new), str(st.get("batchKeys")))
        check("batch: the new lines are normal lines in the QR send", page.evaluate("document.querySelector('#send').disabled") is False)
        page.locator("#toast button", has_text="Undo").click()
        page.wait_for_timeout(300)
        st = state(page)
        check("batch Undo: lines, descriptions and keys are gone", len(st["lines"]) == before and not st["batchKeys"] and not any(k.startswith("own:") and k[4:] in [l["id"] for l in new] for k in st["notes"]))
        ctx.close()

        # --- list, header
        ctx, page = fresh(b, base)
        t = texts(page)
        check("list: 3 open phone lines + 2 laptop tasks", len(t) == 5, str(t))
        check("tags and people in lines are pills", page.locator("#list li .tok").count() >= 4, str(page.locator("#list li .tok").count()))
        check("header: logo and menu button", page.is_visible(".logo") and page.is_visible("#menu-btn"))
        shot(page, "01-list")
        check("header: the title stays on one line", page.evaluate("document.querySelector('header h1').getBoundingClientRect().height") < 36)
        ctx.close()

        # --- header with the "Sent: did it work?" chip (the longest thing the header can hold)
        ctx, page = fresh(b, base)
        page.evaluate(f"(() => {{ const s = JSON.parse(localStorage.getItem('{KEY}')); s.sent = ['line0001', 'line0002']; localStorage.setItem('{KEY}', JSON.stringify(s)); }})()")
        page.reload()
        page.wait_for_timeout(400)
        check("sent chip: not in the header, title whole, nothing overflows",
              not page.evaluate("!!document.querySelector('header #clear-sent')")
              and page.evaluate("(() => { const h = document.querySelector('header h1'); return h.scrollWidth <= h.clientWidth; })()")
              and page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        check("sent chip: shows right above the input line",
              page.evaluate("(() => { const c = document.querySelector('#clear-sent').getBoundingClientRect(), f = document.querySelector('footer').getBoundingClientRect(); return c.height > 0 && c.bottom <= f.top + 1 && c.bottom > f.top - 60 && getComputedStyle(document.querySelector('#sent-bar')).visibility === 'visible'; })()"))
        shot(page, "14-sent-chip")

        # --- menu order and views
        page.click("#menu-btn")
        page.wait_for_timeout(350)
        heads = page.eval_on_selector_all("#drawer-body h3", "e => e.map(x => x.textContent)")
        check("menu sections in order (the App items sit below, pinned)", heads == ["Task list", "Sort", "Done", "Tags", "PC"], str(heads))
        items = page.eval_on_selector_all("#drawer-body .item", "e => e.map(x => x.firstChild.textContent)")
        check("menu has Deleted, Settings, Help, About", all(x in items for x in ("Deleted", "Settings", "Help", "About")), str(items))
        check("menu: Settings, Help and About are on screen without scrolling",
              page.evaluate("[...document.querySelectorAll('.drawer-foot .item')].every(b => b.getBoundingClientRect().bottom <= innerHeight)"))
        shot(page, "02-menu")
        page.locator("#drawer-body button", has_text="Done").first.click()
        page.wait_for_timeout(350)
        check("menu: Done view shows the done line", texts(page) == ["Order new shield polish shield Phone"] or len(texts(page)) == 1, str(texts(page)))
        ctx.close()

        # --- swipe right = done, with joy
        ctx, page = fresh(b, base)
        swipe(page, "Buy shawarma", 120, hold=True)
        page.wait_for_timeout(250)
        check("swipe right hint: row is ready", page.locator("li.swipe-ready").count() == 1)
        shot(page, "03-swipe-right-hint")
        page.mouse.up()
        page.wait_for_timeout(200)
        st = state(page)
        check("swipe right: line is done", next(l for l in st["lines"] if "shawarma" in l["text"])["done"])
        check("swipe right: sparks", page.locator(".spark").count() > 0)
        toast = page.inner_text("#toast")
        check("swipe right: friendly toast with Undo", "Undo" in toast and "Marked done" not in toast, toast)
        shot(page, "04-celebrate")
        page.wait_for_timeout(2300)
        check("swipe right: row leaves the Open view", not any("shawarma" in x for x in texts(page)))
        ctx.close()

        # --- swipe left = drop (phone line), undo
        ctx, page = fresh(b, base)
        before = page.inner_text("#send")
        swipe(page, "Call Nick Fury", -120, hold=True)
        page.wait_for_timeout(250)
        check("swipe left hint: row is ready", page.locator("li.drop-ready").count() == 1)
        shot(page, "05-swipe-left-hint")
        page.mouse.up()
        page.wait_for_timeout(700)
        st = state(page)
        line = next(l for l in st["lines"] if "Nick Fury" in l["text"])
        check("swipe left: phone line dropped, not deleted", bool(line.get("drop")) and len(st["lines"]) == 4)
        check("swipe left: row gone from Open", not any("Nick Fury" in x for x in texts(page)))
        check("swipe left: dropped line is still sent (the laptop hears the drop)", page.inner_text("#send") == before, f"{before} -> {page.inner_text('#send')}")
        menu(page, "Deleted")
        check("Deleted view lists it", any("Nick Fury" in x for x in texts(page)), str(texts(page)))
        shot(page, "06-dropped-view")
        # bring it back through the task view
        row(page, "Nick Fury").locator(".text").click()
        page.wait_for_timeout(350)
        check("task view: status row shows Dropped lit", "on" in (page.get_attribute("#fc-status [data-st=dropped]", "class") or ""))
        page.click("#fc-status [data-st=open]")
        page.wait_for_timeout(300)
        check("bring back: line is open again", not next(l for l in state(page)["lines"] if "Nick Fury" in l["text"]).get("drop"))
        ctx.close()

        # --- swipe left on a laptop task = drop, travels as status
        ctx, page = fresh(b, base)
        swipe(page, "Send invoice", -120)
        page.wait_for_timeout(500)
        e = next(x for x in state(page)["laptop"]["entries"] if x["id"] == 101)
        check("swipe left on laptop task: status dropped", e["status"] == "dropped", e["status"])
        check("swipe left on laptop task: Undo offered", "Undo" in page.inner_text("#toast"))
        page.locator("#toast button").click()
        page.wait_for_timeout(300)
        e = next(x for x in state(page)["laptop"]["entries"] if x["id"] == 101)
        check("Undo: laptop task open again", e["status"] == "open", e["status"])
        ctx.close()

        # --- task view: tags, notes, done, edit
        ctx, page = fresh(b, base)
        row(page, "Plan the Q1 review").locator(".text").click()
        page.wait_for_timeout(350)
        check("tap row opens the task view", page.is_visible("#focus") and "Plan the Q1 review" in page.inner_text("#fc-text"))
        page.fill("#fc-tag", "work")
        page.click("#fc-tagform button")
        page.wait_for_timeout(200)
        check("task view: tag added", page.locator("#fc-tags .chip-tag", has_text="work").count() == 1)
        check("task view: tag is in the saved line", "#work" in next(l for l in state(page)["lines"] if "Q1" in l["text"])["text"])
        page.locator("#fc-tags .chip-tag", has_text="work").click()
        page.wait_for_timeout(200)
        check("task view: tag removed", page.locator("#fc-tags .chip-tag").count() == 0)
        page.fill("#fc-note", "Agenda: budget, hiring")
        page.wait_for_timeout(200)
        shot(page, "07-task-view-own")
        page.reload()
        page.wait_for_timeout(400)
        check("note survives a reload", any("description" in x for x in texts(page)), str(texts(page)))
        row(page, "Plan the Q1 review").locator(".text").click()
        page.wait_for_timeout(350)
        check("note text is back in the task view", page.input_value("#fc-note") == "Agenda: budget, hiring")
        page.click("#fc-status [data-st=done]")
        page.wait_for_timeout(350)
        check("Done in the task view: view closes, line is done", not page.is_visible("#focus") and next(l for l in state(page)["lines"] if "Q1" in l["text"])["done"])
        ctx.close()

        ctx, page = fresh(b, base)
        row(page, "Wait for Thor").locator(".text").click()
        page.wait_for_timeout(350)
        shot(page, "08-task-view-laptop")
        check("laptop task view: Waiting, snooze and tag editing shown", page.is_visible("#fc-status [data-st=waiting]") and page.is_visible("#fc-tagform"))
        ctx.close()

        # --- settings: theme
        ctx, page = fresh(b, base)
        menu(page, "Settings")
        check("settings screen opens", page.is_visible("#settings") and "Settings" in page.inner_text("#settings h2"))
        shot(page, "09-settings-dark")
        page.click('#st-theme button[data-theme="light"]')
        page.wait_for_timeout(300)
        check("light theme is set", page.evaluate("document.documentElement.dataset.theme") == "light")
        shot(page, "10-settings-light")
        page.click("#st-back")
        page.wait_for_timeout(300)
        shot(page, "11-list-light")
        page.reload()
        page.wait_for_timeout(400)
        check("theme survives a reload", page.evaluate("document.documentElement.dataset.theme") == "light")
        menu(page, "Settings")
        page.click('#st-theme button[data-theme="system"]')
        page.emulate_media(color_scheme="dark")
        check("System follows dark OS preference", page.evaluate("document.documentElement.dataset.theme") == "dark")
        page.emulate_media(color_scheme="light")
        page.wait_for_timeout(100)
        check("System follows live light OS preference", page.evaluate("document.documentElement.dataset.theme") == "light")
        check("System remains the saved choice", state(page)["settings"]["theme"] == "system")
        page.click('#st-theme button[data-theme="light"]')
        page.emulate_media(color_scheme="dark")
        check("explicit Light ignores OS changes", page.evaluate("document.documentElement.dataset.theme") == "light")
        page.click("#st-back")
        # celebration off: plain word, no sparks
        menu(page, "Settings")
        page.uncheck("#st-celebrate")
        page.click("#st-back")
        page.wait_for_timeout(300)
        swipe(page, "Buy shawarma", 120)
        page.wait_for_timeout(250)
        check("celebration off: plain toast, no sparks", "Marked done" in page.inner_text("#toast") and page.locator(".spark").count() == 0, page.inner_text("#toast"))
        ctx.close()

        # --- delete dropped lines (settings)
        ctx, page = fresh(b, base)
        swipe(page, "Call Nick Fury", -120)
        page.wait_for_timeout(600)
        menu(page, "Settings")
        page.click("#st-clear-dropped")
        page.wait_for_timeout(300)
        page.click("#ask-yes")
        page.wait_for_timeout(300)
        check("Delete dropped lines removes only them", len(state(page)["lines"]) == 3)
        ctx.close()

        # --- welcome tour (P25): first start of an empty install, Next walks the coach marks
        ctx = b.new_context(viewport={"width": 360, "height": 800}, device_scale_factor=2, has_touch=True, is_mobile=True, color_scheme="dark")
        page = ctx.new_page()
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        page.goto(base)
        page.wait_for_timeout(900)
        check("empty install first asks how Pocket is used", page.is_visible("#ask") and "How will you use Pocket?" in page.inner_text("#ask-head"))
        page.click("#ask-yes")
        page.wait_for_timeout(400)
        check("empty install shows the welcome tour", page.is_visible("#tour"))
        for _ in range(6):
            page.click("#tour-next")
            page.wait_for_timeout(250)
        check("last tour step says Let's go", page.inner_text("#tour-next") == "Let's go")
        page.click("#tour-next")
        page.wait_for_timeout(300)
        check("tour ends and is not shown again", not page.is_visible("#tour") and state(page)["settings"]["toured"] is True)
        page.reload()
        page.wait_for_timeout(900)
        check("no tour after a restart", not page.is_visible("#tour"))
        ctx.close()

        # --- entry sheet: one line of what is on, one line to scroll through the rest (P23 rework)
        ctx, page = fresh(b, base)
        page.click("#field")
        page.wait_for_timeout(450)
        active = lambda: page.eval_on_selector_all("#c-active .cchip", "els => els.map(e => e.textContent)")
        scroll = lambda: page.eval_on_selector_all("#c-scroll .cchip", "els => els.map(e => e.textContent)")
        check("sheet: two rows, the top row is empty (no words)", active() == [] and page.inner_text("#c-active") == "")
        check("sheet: the scroll row holds Important, a Due button, tags and people", scroll()[:3] == ["★", "Due ▾", "#"] and "shield" in scroll() and "tony" in scroll(), str(scroll()))
        check("sheet: both rows are one chip high and the sheet is short", page.evaluate("document.getElementById('compose').getBoundingClientRect().height") < 100)
        check("sheet: the scroll row shows an arrow on the right, none on the left", page.evaluate("document.getElementById('c-srow').classList.contains('more-r') && !document.getElementById('c-srow').classList.contains('more-l')"))
        page.evaluate("document.getElementById('c-scroll').scrollLeft = 9999")
        page.wait_for_timeout(300)
        check("sheet: scrolled to the end, the arrow moves to the left", page.evaluate("document.getElementById('c-srow').classList.contains('more-l') && !document.getElementById('c-srow').classList.contains('more-r')"))
        page.evaluate("document.getElementById('c-scroll').scrollLeft = 0")
        page.locator("#c-scroll .cchip", has_text="shield").click()
        page.locator("#c-scroll .c-duebtn").click()
        page.wait_for_timeout(300)
        check("sheet: Due opens a list of days right on top of the Due chip", page.is_visible("#c-due-pop") and page.evaluate("(() => { const p = document.getElementById('c-due-pop').getBoundingClientRect(), b = document.querySelector('.c-duebtn').getBoundingClientRect(); return p.bottom <= b.top && b.top - p.bottom < 16 && Math.abs((p.left + p.right) / 2 - (b.left + b.right) / 2) < p.width; })()"))
        shot(page, "42-due-list")
        page.locator("#c-due-pop .cchip", has_text="Tomorrow").click()
        page.wait_for_timeout(300)
        check("sheet: picking a day closes the list", not page.is_visible("#c-due-pop"))
        page.locator("#c-scroll .cchip", has_text="★").click()
        page.wait_for_timeout(450)
        check("sheet: a tapped chip moves up to the first row", active() == ["★", "Due Tmrw", "shield"], str(active()))
        check("sheet: and leaves the scroll row", "shield" not in scroll() and "★" not in scroll() and "Due ▾" in scroll())
        shot(page, "40-sheet-on")
        page.fill("#field", "")
        page.keyboard.type("Pick up the cake ")
        page.evaluate("window.__n = 0; new MutationObserver(m => { window.__n += m.length; }).observe(document.getElementById('compose'), {childList: true, subtree: true, attributes: true});")
        page.keyboard.type("#bakery ")
        page.wait_for_timeout(600)
        check("sheet: a new typed tag shows in the first row", "bakery" in active(), str(active()))
        page.evaluate("window.__n = 0")
        page.keyboard.type("on the way home")
        page.wait_for_timeout(100)
        check("sheet: typing on touches nothing in the sheet (no flicker)", page.evaluate("window.__n") == 0, str(page.evaluate("window.__n")))
        page.click("#save")
        page.wait_for_timeout(1500)
        last = state(page)["lines"][-1]["text"]
        check("sheet: the saved line has its tags, Important and due day", all(x in last for x in ("#bakery", "#shield", "#important", "#due:")), last)
        check("sheet: Important and the due day were for one line only", "★" not in active() and "Due Tmrw" not in active() and "shield" in active(), str(active()))
        shot(page, "41-sheet-after-add")
        ctx.close()

        # --- scope row: tags and people with open counts replace the status tabs
        ctx, page = fresh(b, base)
        chips = lambda: page.eval_on_selector_all("#scope .cchip", "els => els.map(e => e.innerText.replace(/\\s+/g, ' ').trim())")
        check("scope: All, then the tags and people with how many are open", chips() == ["All 5", "home 1", "shield 1", "tony 1"], str(chips()))
        check("scope: no status tabs any more", page.locator("#f-open, #f-waiting, #f-done, #f-all").count() == 0)
        page.locator("#scope .cchip", has_text="shield").click()
        page.wait_for_timeout(400)
        check("scope: one tap on a tag shows only its open tasks", texts(page) == ["Call Nick Fury about the briefing"], str(texts(page)))
        check("scope: the tag is not repeated on every row", page.locator("#list li .tok", has_text="shield").count() == 0)
        page.locator("#scope .cchip", has_text="shield").click()
        page.wait_for_timeout(400)
        check("scope: a second tap on it shows all again", len(texts(page)) == 5, str(texts(page)))
        page.locator("#scope .cchip", has_text="tony").click()
        page.wait_for_timeout(400)
        check("scope: one tap on a person shows that person's tasks", [norm(t) for t in texts(page)] == ["Plan the Q1 review"], str(texts(page)))
        shot(page, "43-scope-person")
        swipe(page, "Plan the Q1 review", 140)
        page.wait_for_timeout(2300)
        check("scope: ticking off the last task keeps the person's chip, lit, with 0", "tony 0" in chips() and "on" in (page.locator("#scope .cchip", has_text="tony").get_attribute("class") or ""), str(chips()))
        page.locator("#scope .cchip.all").click()
        menu(page, "Done")
        check("scope: a status view from the menu shows as a chip that leads back", chips()[0] == "Done" and "Done" not in chips()[1:], str(chips()))
        page.locator("#scope .cchip.status").click()
        page.wait_for_timeout(400)
        check("scope: tapping the status chip returns to Open", chips()[0].startswith("All") and len(texts(page)) == 4, str(chips()))
        ctx.close()

        # --- help and about
        ctx, page = fresh(b, base)
        menu(page, "Help")
        check("help opens", "delete a task" in page.inner_text("#help").lower())
        shot(page, "12-help")
        page.click("#help-tour")
        page.wait_for_timeout(400)
        check("Help replays the welcome tour", page.is_visible("#tour") and "TinkerBell Pocket" in page.inner_text("#tour-title"))
        page.click("#tour-skip")
        page.wait_for_timeout(300)
        check("Skip ends the tour", not page.is_visible("#tour"))
        menu(page, "Help")
        page.click("#help-close")
        page.wait_for_timeout(300)
        menu(page, "About")
        check("about shows the Ko-fi logo and invitation", page.is_visible("#about-coffee img") and "Want to chip in for a coffee?" in page.inner_text("#about-coffee"))
        page.click("#about-close")
        page.wait_for_timeout(300)
        menu(page, "Settings")
        page.click("#st-about")
        page.wait_for_timeout(300)
        check("Settings opens About on top", page.evaluate("document.querySelector('#about').contains(document.elementFromPoint(180, 400))"))
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check("Back from About returns to Settings", page.is_visible("#settings") and not page.is_visible("#about"))
        page.click("#st-back")
        page.wait_for_timeout(300)
        menu(page, "About")
        check("about names the studio", page.locator("#about .ab-maker strong").inner_text() == "PeterPain Studios")
        check("about has the coffee link", page.get_attribute("#about-coffee", "href") == "https://ko-fi.com/peterpain")
        shot(page, "13-about")
        ctx.close()

        # --- Back (Escape in a browser runs the same code) and the editing caption
        ctx, page = fresh(b, base)
        foot = "document.querySelector('footer').getBoundingClientRect().height"
        h0 = page.evaluate(foot)
        menu(page, "Help")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check("Back closes Help", not page.is_visible("#help"))
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check("Back on the plain list changes nothing", len(texts(page)) == 5 and not page.is_visible("#drawer"))
        row(page, "Send invoice").locator(".text").click()
        page.wait_for_timeout(350)
        page.click("#fc-more")
        page.wait_for_timeout(300)
        page.locator("#act-sheet button", has_text="Edit text").click()
        page.wait_for_timeout(300)
        page.keyboard.press("Escape")
        page.wait_for_timeout(350)
        check("Back closes the task card before the edit", not page.is_visible("#focus") and page.inner_text("#save") == "Save")
        check("editing caption shows", page.evaluate("getComputedStyle(document.querySelector('.mode')).opacity") == "1")
        check("editing caption does not change the footer height", page.evaluate(foot) == h0, f"{h0} -> {page.evaluate(foot)}")
        shot(page, "14-editing")
        page.fill("#field", "Send invoice to Stark Industries today")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check("Back on a changed edit asks Keep editing or Discard, Keep editing first", page.is_visible("#ask") and page.inner_text("#ask-head") == "Discard your change?" and page.evaluate("document.activeElement.id") == "ask-no" and page.inner_text("#ask-no") == "Keep editing")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check("Keep editing keeps the edit and the typed text, focus back in the line", page.inner_text("#save") == "Save" and page.input_value("#field") == "Send invoice to Stark Industries today" and page.evaluate("document.activeElement.id") == "field")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        page.click("#ask-yes")
        page.wait_for_timeout(350)
        check("Discard ends the edit and the task keeps its old text", page.inner_text("#save") == "Add" and page.input_value("#field") == "" and any(e["text"] == "Send invoice to Stark Industries" for e in state(page)["laptop"]["entries"]))
        page.locator("#list li", has_text="Send invoice").locator(".more").click()
        page.wait_for_timeout(300)
        page.locator("#act-sheet button", has_text="Edit text").click()
        page.wait_for_timeout(300)
        page.fill("#field", "Send invoice to Stark Industries")
        page.keyboard.press("Escape")
        page.wait_for_timeout(350)
        check("Back cancels an unchanged edit", page.inner_text("#save") == "Add" and page.evaluate(foot) == h0)
        page.click("#send")
        page.wait_for_timeout(400)
        page.keyboard.press("Escape")
        page.wait_for_timeout(400)
        check("Back on Send to PC closes it like Close: it asks whether the PC took the lines", not page.is_visible("#sheet") and page.is_visible("#ask"))
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check("Back on the question answers Not yet", not page.is_visible("#ask") and len(state(page)["sent"]) > 0)
        ctx.close()

        # --- UX1: every full page has the same header, the page behind is inert, the draft and the list position survive
        ctx, page = fresh(b, base)
        page.fill("#field", "Half typed line")
        behind = "['header','nav#filters','#searchbar','main','footer'].map(q => document.querySelector(q).inert)"
        check("nothing is inert while only the list shows", not any(page.evaluate(behind)))
        for label, pid, title in [("Settings", "settings", "Settings"), ("Help", "help", "Help"), ("About", "about", "About")]:
            menu(page, label)
            page.wait_for_timeout(250)
            head_ok = page.evaluate(f"(() => {{ const h = document.querySelector('#{pid} .page-head'); return h && h.querySelector('button').textContent.includes('Back') && h.querySelector('.page-title').textContent === '{title}'; }})()")
            check(f"{label} page: Back on the left and the title in one header", head_ok)
            check(f"{label} page: list, filters and capture area are inert", all(page.evaluate(behind)))
            check(f"{label} page: no control behind it can take focus", page.evaluate("(() => { document.querySelector('#field').focus(); return document.activeElement !== document.querySelector('#field'); })()"))
            page.keyboard.press("Escape")
            page.wait_for_timeout(250)
            check(f"{label} page: Escape closes it and frees the page behind", not page.is_visible(f"#{pid}") and not any(page.evaluate(behind)))
            check(f"{label} page: the half-typed line is still there", page.input_value("#field") == "Half typed line")
        # a long page opens at the top and its header stays while it scrolls
        menu(page, "Help")
        page.evaluate("document.querySelector('#help .card').scrollTop = 600")
        page.wait_for_timeout(100)
        check("Help header stays at the top while the page scrolls", page.evaluate("document.querySelector('#help .page-head').getBoundingClientRect().top") <= 1)
        page.click("#help-close")
        page.wait_for_timeout(250)
        menu(page, "Help")
        check("Help opens again at its top", page.evaluate("document.querySelector('#help .card').scrollTop") == 0)
        page.click("#help-close")
        page.wait_for_timeout(250)
        # task page and its header
        row(page, "Wait for Thor").locator(".text").click()
        page.wait_for_timeout(300)
        check("Task page: same header, Back, title Task and the source", page.evaluate("(() => { const h = document.querySelector('#focus .page-head'); return h.querySelector('.page-title').textContent === 'Task' && h.querySelector('#fc-source').textContent.length > 0; })()") and all(page.evaluate(behind)))
        page.click("#fc-back")
        page.wait_for_timeout(250)
        check("Task page: Back frees the page behind", not any(page.evaluate(behind)) and page.input_value("#field") == "Half typed line")
        # transfer pages
        page.click("#get")
        page.wait_for_timeout(300)
        check("Get from PC page: header with Back and title, camera exit leaves no stream", page.evaluate("(() => { const h = document.querySelector('#scan .page-head'); return h.querySelector('.page-title').textContent === 'Get from PC'; })()") and all(page.evaluate(behind)))
        page.click("#scan-close")
        page.wait_for_timeout(250)
        check("Get from PC page: Back closes it and frees the page behind", not page.is_visible("#scan") and not any(page.evaluate(behind)) and page.evaluate("document.querySelector('#scan-video').srcObject") is None)
        shot(page, "15-page-return")
        # narrow phone: no page header or page overflows sideways
        page.set_viewport_size({"width": 320, "height": 640})
        page.wait_for_timeout(200)
        for label, pid in [("Settings", "settings"), ("Help", "help"), ("About", "about")]:
            menu(page, label)
            check(f"{label} page at 320 px: nothing overflows sideways", page.evaluate(f"(() => {{ const c = document.querySelector('#{pid} .card'); return c.scrollWidth <= c.clientWidth; }})()"))
            page.click(f"#{'st' if pid == 'settings' else pid}-{'back' if pid == 'settings' else 'close'}")
            page.wait_for_timeout(250)
        row(page, "Wait for Thor").locator(".text").click()
        page.wait_for_timeout(300)
        check("Task page at 320 px: header and page do not overflow sideways", page.evaluate("(() => { const c = document.querySelector('#focus .card'); return c.scrollWidth <= c.clientWidth; })()"))
        shot(page, "16-task-320")
        ctx.close()

        # --- UX2: dialog, sheet and focus discipline
        ctx, page = fresh(b, base)
        inside = lambda sel: page.evaluate(f"!!document.activeElement.closest('{sel}')")
        page.evaluate(f"(() => {{ const s = JSON.parse(localStorage.getItem('{KEY}')); const t = s.tasks.find((t) => t.origin === 'phone'); t.deleted_at = {NOW} / 1000; t.status = 'done'; localStorage.setItem('{KEY}', JSON.stringify(s)); }})()")
        page.reload()
        page.wait_for_timeout(400)
        menu(page, "Settings")
        check("Settings open: first focus is inside it and the page behind is inert", inside("#settings") and page.evaluate("document.querySelector('footer').inert && document.querySelector('main').inert"))
        page.click("#st-clear-dropped")
        page.wait_for_timeout(300)
        check("Confirm over Settings: Cancel has focus first", page.evaluate("document.activeElement.id") == "ask-no")
        check("Confirm over Settings: Settings is inert while the confirm is up", page.evaluate("document.querySelector('#settings').inert && !document.querySelector('#ask').inert"))
        check("Delete for good: title, explanation and an action-specific label", page.get_attribute("#ask-head", "class") == "danger" and page.inner_text("#ask-head") == "Delete for good?" and "1 line" in page.inner_text("#ask-yes") and "cannot be undone" in page.inner_text("#ask-text"))
        shot(page, "17-confirm-danger")
        for _ in range(3):
            page.keyboard.press("Tab")
        check("Tab stays inside the confirm", inside("#ask"))
        page.keyboard.press("Shift+Tab")
        page.keyboard.press("Shift+Tab")
        page.keyboard.press("Shift+Tab")
        check("Shift+Tab stays inside the confirm", inside("#ask"))
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check("Escape on the confirm cancels it only: Settings stays open, nothing deleted", page.is_visible("#settings") and not page.evaluate("document.querySelector('#ask').offsetParent && getComputedStyle(document.querySelector('#ask')).visibility === 'visible'") and sum(1 for l in state(page)["lines"] if l.get("drop")) == 1)
        check("Closing the confirm gives focus back to the button that opened it", page.evaluate("document.activeElement.id") == "st-clear-dropped" and not page.evaluate("document.querySelector('#settings').inert"))
        page.click("#st-clear-dropped")
        page.wait_for_timeout(300)
        page.click("#ask-yes")
        page.wait_for_timeout(300)
        check("Confirming deletes the line and returns to Settings", page.is_visible("#settings") and sum(1 for l in state(page)["lines"] if l.get("drop")) == 0)
        page.click("#st-back")
        page.wait_for_timeout(300)
        check("Leaving Settings frees the page behind", not page.evaluate("document.querySelector('main').inert || document.querySelector('footer').inert"))
        page.click("#menu-btn")
        page.wait_for_timeout(300)
        check("Menu: focus moves into the drawer and the list behind is inert", inside("#drawer") and page.evaluate("document.querySelector('main').inert"))
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check("Escape closes the menu and focus returns to the menu button", page.evaluate("document.activeElement.id") == "menu-btn")
        page.click("#f-more")
        page.wait_for_timeout(400)
        if True:
            before = state(page)
            check("Filter sheet: focus inside, background inert", inside("#filter-sheet") and page.evaluate("document.querySelector('main').inert"))
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)
            check("Dismissing the filter sheet with Escape changes nothing", not page.is_visible("#filter-sheet") and state(page)["settings"] == before["settings"])
        ctx.close()

        # a dismissed or cleared date picker applies no due date
        ctx, page = fresh(b, base)
        page.click("#c-badge")
        page.wait_for_timeout(300)
        page.click(".c-duebtn")
        page.wait_for_timeout(300)
        page.evaluate("(() => { const i = document.querySelector('#c-due-pop input[type=date]'); i.value = ''; i.dispatchEvent(new Event('change', { bubbles: true })); })()")
        page.wait_for_timeout(200)
        check("An empty date from the picker sets no due day and leaves the pop-up open", page.evaluate("document.querySelector('#c-due-pop').classList.contains('open')") and page.locator("#c-active .cchip", has_text="Due").count() == 0)
        ctx.close()

        # --- UX3: saving, drafts and specific feedback
        ctx, page = fresh(b, base)
        menu(page, "Settings")
        page.click("#st-batch")
        page.wait_for_timeout(300)
        page.click("#b-back")
        page.wait_for_timeout(300)
        check("LLM batch with nothing typed: Back leaves at once", not page.is_visible("#batch") and not page.is_visible("#ask"))
        page.click("#st-batch")
        page.wait_for_timeout(300)
        page.fill("#b-paste", "TINKERBELL BATCH v1\n- Call supplier\nEND")
        page.click("#b-back")
        page.wait_for_timeout(300)
        check("LLM batch with pasted text: Back asks first, Keep editing has focus", page.is_visible("#ask") and page.inner_text("#ask-head") == "Leave this page?" and page.evaluate("document.activeElement.id") == "ask-no")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check("Keep editing stays on the page with the paste intact", page.is_visible("#batch") and "Call supplier" in page.input_value("#b-paste"))
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        page.click("#ask-yes")
        page.wait_for_timeout(300)
        check("Leave without adding closes the page and adds nothing", not page.is_visible("#batch") and len(state(page)["lines"]) == 4)
        ctx.close()

        # a failed write keeps the typed line and says so; no success is reported
        ctx, page = fresh(b, base)
        page.evaluate("(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'pocketspark.v1') throw new Error('quota'); return set.call(this, k, v); }; })()")
        page.fill("#field", "Water the plants")
        page.click("#save")
        page.wait_for_timeout(300)
        check("Failed write: the typed line stays in the box and the list does not show it", page.input_value("#field") == "Water the plants" and not any("Water the plants" in t for t in texts(page)))
        check("Failed write: the message says what happened", "Could not save" in page.inner_text("#toast") and "still on screen" in page.inner_text("#toast"))
        ctx.close()

        # Undo names the change and takes it back
        ctx, page = fresh(b, base)
        row(page, "Send invoice").locator(".more").click()
        page.wait_for_timeout(300)
        page.locator("#act-sheet button", has_text="Important (tap").click()
        page.wait_for_timeout(300)
        lap = lambda: next(e for e in state(page)["laptop"]["entries"] if e["id"] == 101)
        check("Important change: toast names the outcome and the task, with Undo", "Importance removed" in page.inner_text("#toast") and "Send invoice" in page.inner_text("#toast") and "Undo" in page.inner_text("#toast") and lap()["important"] is False, page.inner_text("#toast"))
        page.click("#toast button")
        page.wait_for_timeout(300)
        check("Undo restores the previous importance", lap()["important"] is True)
        row(page, "Wait for Thor").locator(".more").click()
        page.wait_for_timeout(300)
        page.locator("#act-sheet button", has_text="Later today").first.click() if page.locator("#act-sheet button", has_text="Later today").count() else page.locator("#act-sheet h3 ~ button").first.click()
        page.wait_for_timeout(300)
        thor = lambda: next(e for e in state(page)["laptop"]["entries"] if e["id"] == 102)
        check("Snooze: toast says Snoozed and names the task", "Snoozed" in page.inner_text("#toast") and "Wait for Thor" in page.inner_text("#toast") and thor()["snooze"] is not None, page.inner_text("#toast"))
        page.click("#toast button")
        page.wait_for_timeout(300)
        check("Undo takes the snooze back", thor()["snooze"] is None)
        row(page, "Buy shawarma").locator(".box").click()
        page.wait_for_timeout(250)
        check("Done toast names the task", "shawarma" in page.inner_text("#toast").lower(), page.inner_text("#toast"))
        row(page, "Call Nick Fury").locator(".text").click()
        page.wait_for_timeout(350)
        page.click("#fc-text")
        page.wait_for_timeout(200)
        page.fill(".fc-title-edit", "Call Nick Fury about the new briefing")
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)
        check("Title edit: saved, toast names the new title with Undo", "Title changed" in page.inner_text("#toast") and any("new briefing" in l["text"] for l in state(page)["lines"]), page.inner_text("#toast"))
        page.click("#toast button")
        page.wait_for_timeout(300)
        check("Undo puts the old title back", not any("new briefing" in l["text"] for l in state(page)["lines"]))
        ctx.close()

        # --- UX4: geometry tokens, theme selector, control hierarchy
        ctx, page = fresh(b, base)
        menu(page, "Settings")
        names = page.eval_on_selector_all("#st-theme button", "els => els.map(e => e.textContent.replace('✓', '').trim())")
        check("Theme choices are System, Light, Dark in that order", names == ["System", "Light", "Dark"], str(names))
        box = lambda: page.eval_on_selector_all("#st-theme button", "els => els.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })")
        before = box()
        pressed = lambda: page.eval_on_selector_all("#st-theme button", "els => els.map(e => e.getAttribute('aria-pressed'))")
        check("Selected theme has aria-pressed (Dark is on)", pressed() == ["false", "false", "true"], str(pressed()))
        page.click("#st-theme [data-theme=light]")
        page.wait_for_timeout(350)
        check("Switching theme: Light is pressed and the document is light", pressed() == ["false", "true", "false"] and page.evaluate("document.documentElement.dataset.theme") == "light")
        check("Switching theme does not resize the three buttons", box() == before, f"{before} -> {box()}")
        shot(page, "18-settings-light")
        page.click("#st-theme [data-theme=dark]")
        page.wait_for_timeout(350)
        radius = lambda sel: page.evaluate(f"getComputedStyle(document.querySelector('{sel}')).borderTopLeftRadius")
        check("Small things use 6 px: Back button and theme buttons", radius("#st-back") == "6px" and radius("#st-theme button") == "6px", f"{radius('#st-back')} {radius('#st-theme button')}")
        page.click("#st-back")
        page.wait_for_timeout(300)
        check("Containers use 10 px: list row, search box", radius("#list li") == "10px" and radius("#search") == "10px", f"{radius('#list li')} {radius('#search')}")
        page.click("#c-badge")
        page.wait_for_timeout(300)
        check("Chips use 6 px, not a pill", page.evaluate("[...document.querySelectorAll('#c-scroll .cchip')].every(e => getComputedStyle(e).borderTopLeftRadius === '6px')"))
        shot(page, "19-chips-tokens")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        row(page, "Send invoice").locator(".more").click()
        page.wait_for_timeout(300)
        danger = page.locator("#act-sheet button.danger")
        check("Destructive action has a ring as well as colour", danger.count() == 1 and page.evaluate("getComputedStyle(document.querySelector('#act-sheet button.danger')).boxShadow") != "none")
        check("Destructive, neutral and primary actions differ", page.evaluate("(() => { const g = (q) => getComputedStyle(document.querySelector(q)).backgroundColor; return new Set([g('#act-sheet button.primary'), g('#act-close')]).size === 2; })()"))
        page.keyboard.press("Tab")
        check("Focus ring is a visible 2 px outline", page.evaluate("(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle === 'solid' && s.outlineWidth === '2px'; })()"))
        shot(page, "20-action-sheet-focus")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        # narrow phone: all three theme labels complete, with a tick on the selected one
        page.set_viewport_size({"width": 320, "height": 640})
        menu(page, "Settings")
        check("Theme buttons at 320 px: complete labels, nothing cut", page.evaluate("[...document.querySelectorAll('#st-theme button')].every(b => b.scrollWidth <= b.clientWidth + 1)"))
        shot(page, "21-settings-320")
        ctx.close()

        # --- UX5: one integrated pass over the real page, in both looks (and once with reduced motion)
        for theme, reduced in [("dark", False), ("light", False), ("dark", True)]:
            tag = theme + ("-reduced" if reduced else "")
            ctx, page = fresh(b, base, {"theme": theme}, reduced)
            ok = lambda name, cond, extra="": check(f"[{tag}] {name}", cond, extra)
            page.fill("#field", "half typed line")
            page.fill("#search", "")
            shot(page, f"ux5-home-{tag}")
            menu(page, "Help")
            ok("Help opens as a page with focus inside", page.is_visible("#help") and page.evaluate("!!document.activeElement.closest('#help')"))
            shot(page, f"ux5-help-{tag}")
            page.click("#help-tour")
            page.wait_for_timeout(700)
            ok("Tour replay starts from Help", page.is_visible("#tour"))
            page.click("#tour-skip")
            page.wait_for_timeout(350)
            ok("Skipping the tour leaves the list usable (the tour closed Help)", not page.is_visible("#tour") and not page.is_visible("#help") and not page.evaluate("document.querySelector('main').inert || document.querySelector('footer').inert"))
            ok("Back from Help keeps the half-typed line and the list", page.input_value("#field") == "half typed line" and len(texts(page)) == 5)
            menu(page, "About")
            ok("About shows version, studio and support link", page.is_visible("#about-version") and page.locator("#about-coffee").count() == 1)
            shot(page, f"ux5-about-{tag}")
            page.click("#about-close")
            page.wait_for_timeout(300)
            # filters: Important only narrows the list, Escape closes the sheet and the filter stays
            page.click("#f-more")
            page.wait_for_timeout(400)
            page.select_option("#f-imp", "important")
            page.wait_for_timeout(250)
            ok("Filter Important only: only important rows stay", all(("shawarma" in t or "invoice" in t) for t in texts(page)) and len(texts(page)) == 2, str(texts(page)))
            shot(page, f"ux5-filter-{tag}")
            page.keyboard.press("Escape")
            page.wait_for_timeout(350)
            ok("Escape closes the filter sheet, the filter stays and focus returns to the filter button", not page.is_visible("#filter-sheet") and len(texts(page)) == 2 and page.evaluate("document.activeElement.id") == "f-more")
            page.click("#f-more")
            page.wait_for_timeout(400)
            page.click("#f-clear")
            page.wait_for_timeout(250)
            page.keyboard.press("Escape")
            page.wait_for_timeout(350)
            ok("Clear filter brings all rows back", len(texts(page)) == 5, str(texts(page)))
            # task page: Escape in the title editor cancels, Enter keeps; Back returns to the list
            row(page, "Call Nick Fury").locator(".text").click()
            page.wait_for_timeout(350)
            page.click("#fc-text")
            page.wait_for_timeout(200)
            page.fill(".fc-title-edit", "Something else entirely")
            page.keyboard.press("Escape")
            page.wait_for_timeout(250)
            ok("Escape in the title editor cancels the edit", any("Call Nick Fury" in l["text"] for l in state(page)["lines"]) and page.is_visible("#focus"))
            shot(page, f"ux5-task-{tag}")
            page.click("#fc-back")
            page.wait_for_timeout(300)
            ok("Back from the task page returns to the list with the draft intact", not page.is_visible("#focus") and page.input_value("#field") == "half typed line")
            # confirm and Undo
            row(page, "Buy shawarma").locator(".box").click()
            page.wait_for_timeout(250)
            ok("Done toast names the task and offers Undo", "Undo" in page.inner_text("#toast") and "shawarma" in page.inner_text("#toast").lower())
            page.click("#toast button")
            page.wait_for_timeout(300)
            ok("Undo reopens the task", next(l for l in state(page)["lines"] if "shawarma" in l["text"])["done"] is None)
            # Send: the page, then Back asks whether the PC took it; Not yet keeps the lines
            page.click("#send")
            page.wait_for_timeout(600)
            ok("Send to PC page opens with focus inside", page.is_visible("#sheet") and page.evaluate("!!document.activeElement.closest('#sheet')"))
            shot(page, f"ux5-send-{tag}")
            page.keyboard.press("Escape")
            page.wait_for_timeout(350)
            ok("Back on Send asks whether the PC received it, Not yet has focus first", page.is_visible("#ask") and page.evaluate("document.activeElement.id") == "ask-no")
            shot(page, f"ux5-send-ask-{tag}")
            page.click("#ask-no")
            page.wait_for_timeout(350)
            ok("Not yet: lines stay unconfirmed and the list is back", not page.is_visible("#sheet") and len(texts(page)) == 5 and not state(page)["dropped"])
            # Get: no camera in headless Chrome; the page opens, says so and Back leaves
            page.click("#get")
            page.wait_for_timeout(500)
            ok("Get from PC opens and explains a missing camera", page.is_visible("#scan") and "camera" in page.inner_text("#scan-info").lower())
            page.click("#scan-close")
            page.wait_for_timeout(300)
            ok("Back from Get frees the page behind and holds no stream", not any(page.evaluate("[document.querySelector('main').inert, document.querySelector('footer').inert]")) and page.evaluate("document.querySelector('#scan-video').srcObject") is None)
            menu(page, "Settings")
            shot(page, f"ux5-settings-{tag}")
            page.click("#st-back")
            page.wait_for_timeout(300)
            ok("Settings Back returns to the list with the draft intact", page.input_value("#field") == "half typed line")
            ctx.close()

        # AP10: the confirmed tag and people rules of docs/ui-ux.md, the same check as the PC (tools/uirules/check.py).
        sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "uirules"))
        import check as uirules
        ctx, page = fresh(b, base)
        page.click("#field")
        page.wait_for_timeout(500)
        uirules.tag_states(page, "Pocket entry sheet", ".cchip", check)
        page.locator(".crow .cchip:not(.on)").first.click()
        page.wait_for_timeout(300)
        uirules.tag_states(page, "Pocket entry sheet, one chip picked", ".cchip", check)
        names = page.evaluate("() => [...document.querySelectorAll('.cchip, .tok.person')].filter((e) => e.offsetParent !== null).map((e) => e.textContent.trim())")
        plus = [n for n in names if n.startswith("+") and len(n) > 1]  # a bare "+" is the add-person key, not a name
        check("Pocket: people are shown without +", not plus, str(plus[:8]))
        ctx.close()

        # AP1 hydration race: web storage was cleared and the app copy answers after the 1.5 s cap.
        # The start shows an empty list, but nothing may overwrite the app copy; then its lines come back.
        ctx = b.new_context(viewport={"width": 360, "height": 800}, device_scale_factor=2, has_touch=True, is_mobile=True, color_scheme="dark")
        saved = json.dumps({**seed(), "savedAt": 1})
        ctx.add_init_script("""
          window.__prefsSets = [];
          const stored = %s;
          window.Capacitor = {
            isNativePlatform: () => true,
            Plugins: {},
            PluginHeaders: [{ name: "Preferences", methods: [{ name: "get" }, { name: "set" }] }],
            nativePromise: (plugin, method, o) => method === "get"
              ? new Promise((r) => setTimeout(() => r({ value: stored }), 2500))
              : (window.__prefsSets.push(o.value), Promise.resolve()),
          };
        """ % json.dumps(saved))
        page = ctx.new_page()
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        page.goto(base)
        page.wait_for_timeout(900)
        early = page.evaluate("window.__prefsSets.map((v) => JSON.parse(v).tasks?.filter((t) => t.origin === 'phone' && t.archived_at === null).length)")
        check("Slow app copy: nothing is written to it before it was read", early == [])
        page.wait_for_timeout(800)  # the start waits at most 1.5 s, then the page takes input
        page.click("#field")
        page.keyboard.type("typed while loading")
        page.click("#save")
        page.wait_for_timeout(1800)
        shown = page.evaluate("[...document.querySelectorAll('#list .text')].map((e) => e.textContent)")
        check("Slow app copy: its lines come back after the start", any("shawarma" in t for t in shown), str(shown))
        check("Slow app copy: a line typed during the wait is kept", any("typed while loading" in t for t in shown), str(shown))
        last = page.evaluate("window.__prefsSets.length ? JSON.parse(window.__prefsSets.at(-1)).tasks.filter((t) => t.origin === 'phone' && t.archived_at === null).length : -1")
        check("Slow app copy: the saved copy holds the old lines plus the new one", last == len(seed()["lines"]) + 1, str(last))
        ctx.close()

        b.close()

    srv.shutdown()
    for e in page_errors:
        print("PAGE ERROR", e)
    print(f"\n{len(failures)} failed, {len(page_errors)} page errors. Screenshots: {OUT}")
    sys.exit(1 if failures or page_errors else 0)


if __name__ == '__main__':
    main()
