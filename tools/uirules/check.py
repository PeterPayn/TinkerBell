#!/usr/bin/env python3
"""Checks the confirmed UI rules of docs/ui-ux.md on the real pages (AP10).

Usage: python3 -I tools/uirules/check.py BASE_URL
BASE_URL is a running tinkerbell-devserver on the seeded fixture (tools/uirules/run.sh starts one).
Exit code 1 when a rule is broken or a page raised an error. Rules that need Windows
(X closes, _ minimizes, the hotkey) are not checked here.
"""
import shutil
import sys

from playwright.sync_api import sync_playwright

failed = []


def check(name, ok, extra=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  [{extra}]" if extra and not ok else ""))
    if not ok:
        failed.append(name)


def chrome():
    for c in ("google-chrome", "chromium", "chromium-browser"):
        p = shutil.which(c)
        if p:
            return p
    return None


# Every visible tag, smart, person or status chip: selected or not, and how light its background and
# text are (relative luminance 0..1, read through a canvas so any colour syntax works) and its alpha.
PC_CHIPS = ".chip.tagchip, .chip.smart, .chip.personchip"
CHIPS = """(sel) => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const read = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return cx.getImageData(0, 0, 1, 1).data; };
  const lum = (d) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(d[0]) + 0.7152 * f(d[1]) + 0.0722 * f(d[2]); };
  return [...document.querySelectorAll(sel)]
    .filter((c) => c.offsetParent !== null && !c.classList.contains('once') && !c.classList.contains('plus') && !c.classList.contains('all'))
    .map((c) => { const s = getComputedStyle(c), bg = read(s.backgroundColor);
      return { on: c.classList.contains('on'), text: c.textContent.trim(), bg: lum(bg), alpha: bg[3] / 255, ink: lum(read(s.color)) }; });
}"""
TEXT_PRIMARY = """() => { const e = document.createElement('i'); e.style.color = 'var(--text-primary)'; document.body.append(e);
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d');
  cx.fillStyle = getComputedStyle(e).color; e.remove(); cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data;
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(d[0]) + 0.7152 * f(d[1]) + 0.0722 * f(d[2]); }"""

# Boxes that must not move when something is clicked or selected (layout stays put).
BOXES = """(sels) => Object.fromEntries(sels.map((s) => { const e = document.querySelector(s);
  if (!e) return [s, null]; const r = e.getBoundingClientRect();
  return [s, [Math.round(r.top), Math.round(r.height), e.scrollHeight > e.clientHeight]]; }))"""


def tag_states(page, where, sel=PC_CHIPS, check=check):
    """docs/ui-ux.md "Tags (all kinds, everywhere)", dark theme: unselected has a dark background and text
    dimmer than selected text; selected is fully opaque and lighter than any unselected background.
    Relative, so a new skin passes as long as the two states keep that order."""
    chips = page.evaluate(CHIPS, sel)
    off = [c for c in chips if not c["on"]]
    on = [c for c in chips if c["on"]]
    check(f"{where}: there are chips to check", len(chips) > 0)
    lit = max([c["ink"] for c in on] + [page.evaluate(TEXT_PRIMARY)])
    bad = [c["text"] for c in off if c["bg"] > 0.05 or c["ink"] >= lit]
    check(f"{where}: unselected chips are dark with muted text", not bad, str(bad[:5]))
    darkest_off = max([c["bg"] for c in off], default=0)
    bad = [c["text"] for c in on if c["alpha"] < 1 or c["bg"] <= darkest_off]
    check(f"{where}: selected chips are opaque and lighter than unselected ones", not bad, str(bad[:5]))


def people_without_plus(page, where):
    """docs/ui-ux.md "People": names never show a "+"; + and - are only typing commands."""
    names = page.evaluate("""() => [...document.querySelectorAll('.chip.personchip, .folders.persons .f-name')]
      .filter((e) => e.offsetParent !== null).map((e) => e.textContent.trim())""")
    bad = [n for n in names if n.startswith("+")]
    check(f"{where}: people are shown without +", not bad, str(bad[:5]))


def main():
    base = sys.argv[1].rstrip("/")
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome(), args=["--no-sandbox"])
        page = b.new_page(viewport={"width": 1100, "height": 720})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base + "/main.html")
        page.wait_for_selector(".rows li.row")
        page.wait_for_timeout(600)

        tag_states(page, "main window")
        people_without_plus(page, "main window")

        # Sidebar wording and order: the section is "Tags"; tags and people reorder by drag.
        heads = page.evaluate("() => [...document.querySelectorAll('.sec-head')].map((e) => e.textContent.replace('▸', '').trim())")
        check("sidebar: the tag section is called Tags", "Tags" in heads and not any("Folder" in h for h in heads), str(heads))
        drag = page.evaluate("""() => [...document.querySelectorAll('.side-section .folders:not(.views) .f-row')]
          .every((r) => r.getAttribute('draggable') === 'true')""")
        check("sidebar: tags and people can be dragged to reorder", drag)

        # Layout stays put: picking a tag adds no line, shows no new button or scrollbar, moves nothing.
        # The list's top edge is the empty spacer under the filter row: rows or an empty note start below it.
        sels = [".filter-row", ".list-view > .filter-row + div", "header.tools", "nav.lists"]
        before = page.evaluate(BOXES, sels)
        tag = page.locator(".side-section .folders:not(.views):not(.persons) .f-name").first
        tag.click()
        page.wait_for_timeout(500)
        after = page.evaluate(BOXES, sels)
        moved = [s for s in sels if before[s] != after[s]]
        check("layout: picking a tag moves nothing and adds no line or scrollbar", not moved, f"{before} -> {after}")
        person = page.locator(".side-section .folders.persons .f-name").first
        person.click(modifiers=["Control"])
        page.wait_for_timeout(500)
        again = page.evaluate(BOXES, sels)
        moved = [s for s in sels if after[s] != again[s]]
        check("layout: adding a person filter moves nothing and adds no line or scrollbar", not moved, f"{after} -> {again}")
        tag_states(page, "main window with filters")

        # Filters: Clear resets everything and jumps to All open.
        page.locator(".filters .chip", has_text="Clear").click()
        page.wait_for_timeout(500)
        status = page.evaluate("() => document.querySelector('.sec-body button.list.on')?.textContent.trim() ?? ''")
        left = page.evaluate("() => document.querySelectorAll('.filters .chip.tagchip, .filters .chip.personchip').length")
        check("filters: Clear jumps to All open", status.startswith("All open"), status)
        check("filters: Clear removes every tag and person filter", left == 0, str(left))
        first = page.evaluate("() => document.querySelector('.sec-body button.list')?.textContent.trim() ?? ''")
        check("filters: All open is first in the status list", first.startswith("All open"), first)

        # Mass actions: more than one entry asks first and names the count.
        boxes = page.locator(".rows li.row input.row-check")
        if boxes.count() >= 2:
            for i in range(2):
                boxes.nth(i).check(force=True)
            for btn, what in ((".filter-row .bulk-btn.ok", "Done"), (".filter-row .bulk-btn.bad", "Delete")):
                page.click(btn)
                page.wait_for_timeout(400)
                text = page.evaluate("() => document.querySelector('.d-title')?.closest('[role=dialog], .modal, aside, div')?.textContent ?? ''")
                check(f"mass action {what}: asks first and names the count", "2" in text and page.locator(".confirm-btns").count() > 0, text[:120])
                if page.locator(".confirm-btns .chip.cancel").count():
                    page.click(".confirm-btns .chip.cancel")
                    page.wait_for_timeout(300)
        else:
            check("mass actions: the seed has two rows to tick", False)

        # Spark: the same chip rules; picking a chip adds no line and moves nothing.
        bar = b.new_page(viewport={"width": 640, "height": 144})
        bar.on("pageerror", lambda e: errors.append(str(e)))
        bar.goto(base + "/bar.html")
        bar.wait_for_timeout(700)
        if bar.locator("text=Not today").count():
            bar.click("text=Not today")
            bar.wait_for_timeout(300)
        tag_states(bar, "Spark")
        people_without_plus(bar, "Spark")
        size = lambda: bar.evaluate("() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight, document.querySelector('.chips')?.getBoundingClientRect().height]")
        start = size()
        chip = bar.locator(".spark-root .chip.tagchip:not(.on), .spark-root .chip.smart:not(.on):not(.plus)").first
        if chip.count():
            chip.click()
            bar.wait_for_timeout(400)
            check("Spark: picking a tag adds no line and moves nothing", size() == start, f"{start} -> {size()}")
            tag_states(bar, "Spark with a tag picked")
        b.close()
    check("no page errors", not errors, "; ".join(errors[:3]))
    print(f"{len(failed)} rule(s) broken" if failed else "all UI rules hold")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
