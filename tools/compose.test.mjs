// TinkerBell Pocket entry sheet: slots, remembered tags, tokens. Run: node --test tools/compose.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { namesIn, pickSlots, swapIn, withTokens, dueWord, parseDue, dueOfText, usable, isTopic } from "../phone/compose.js";

test("names in a line: as typed, once each, smart and due words left out", () => {
  assert.deepEqual(namesIn("milk #Shopping #shopping #due:fri #important #private +Ivan", "#"), ["Shopping"]);
  assert.deepEqual(namesIn("call +Ivan +ivan +Eva", "+"), ["Ivan", "Eva"]);
  assert.deepEqual(namesIn("no marks here", "#"), []);
});

test("usable names are one word without # or +", () => {
  assert.ok(usable("shopping"));
  assert.ok(!usable("two words"));
  assert.ok(!usable("a#b"));
  assert.ok(!isTopic("due:fri"));
  assert.ok(!isTopic("Important"));
});

test("slots: selected first, then used lately, then the pool order; hidden counts the overflow", () => {
  const pool = ["Work", "Personal", "Shopping", "Home", "Car", "Garden", "Books"];
  const a = pickSlots({ pool, selected: ["shopping"], recent: ["car", "home"], n: 5 });
  assert.deepEqual(a.slots, ["Shopping", "Car", "Home", "Work", "Personal"]);
  assert.equal(a.hidden, 0);
  const b = pickSlots({ pool, selected: ["a", "b", "c", "d", "e", "f"], recent: [], n: 5 });
  assert.equal(b.slots.length, 5);
  assert.equal(b.hidden, 1);
  const c = pickSlots({ pool: ["One"], selected: [], recent: [], n: 5 });
  assert.deepEqual(c.slots, ["One"]);
});

test("a name from the All list takes the last unselected slot, others stay", () => {
  const slots = ["Shopping", "Car", "Home", "Work", "Personal"];
  const next = swapIn(slots, "Books", ["Shopping", "Personal"], 5);
  assert.deepEqual(next, ["Shopping", "Car", "Home", "Books", "Personal"]);
  assert.deepEqual(swapIn(slots, "home", [], 5), slots, "already visible: nothing moves");
  assert.deepEqual(swapIn(slots, "Books", slots, 5), slots, "all selected: nothing moves");
  assert.deepEqual(swapIn(["A"], "B", [], 5), ["A", "B"]);
});

const SAT = "2026-11-21"; // a Saturday

test("the saved line carries the sheet's tags, people and due day, without doubles", () => {
  assert.equal(withTokens("milk", { tags: ["Shopping", "Personal"], today: SAT }), "milk #Shopping #Personal");
  assert.equal(withTokens("milk #shopping", { tags: ["Shopping"], today: SAT }), "milk #shopping", "typed tag counts once");
  assert.equal(withTokens("call", { persons: ["Ivan"], due: "tomorrow", today: SAT }), "call +Ivan #due:2026-11-22");
  assert.equal(withTokens("call #due:2026-12-01", { due: "today", today: SAT }), "call #due:2026-12-01", "a typed due word wins");
  assert.equal(withTokens("x", { tags: ["bad name", "due:fri"], today: SAT }), "x", "unusable names are skipped");
  assert.equal(withTokens("  x  ", { today: SAT }), "x");
});

test("smart chips: important and private, once", () => {
  assert.equal(withTokens("a", { important: true, isPrivate: true, today: SAT }), "a #important #private");
  assert.equal(withTokens("a #Important", { important: true, today: SAT }), "a #Important");
  assert.equal(withTokens("a", { today: SAT }), "a");
});

test("a typed due word is saved as the date it meant on the day of typing", () => {
  assert.equal(withTokens("pay #due:tomorrow", { today: SAT }), "pay #due:2026-11-22");
  assert.equal(withTokens("pay #due:nextfri", { today: SAT }), "pay #due:2026-11-27");
  assert.equal(withTokens("pay #due:nonsense", { today: SAT }), "pay #due:nonsense", "unknown words stay as typed");
});

test("due grammar matches the PC (2026-11-21 is a Saturday)", () => {
  const d = (s) => parseDue(s, SAT);
  assert.equal(d("today"), "2026-11-21");
  assert.equal(d("tomorrow"), "2026-11-22");
  assert.equal(d("mon"), "2026-11-23", "next Monday, never today");
  assert.equal(d("Saturday"), "2026-11-28", "a weekday is never today");
  assert.equal(d("nextfri"), "2026-11-27");
  assert.equal(d("next fri"), "2026-11-27");
  assert.equal(d("nextweek"), "2026-11-23");
  assert.equal(d("2w"), "2026-12-05");
  assert.equal(d("in 3 days"), "2026-11-24");
  assert.equal(d("1m"), "2026-12-21");
  assert.equal(d("2026-12-24"), "2026-12-24");
  assert.equal(d("2026-02-30"), null);
  assert.equal(d("1234d"), null, "at most 3 digits");
  assert.equal(d("soon"), null);
  assert.equal(parseDue("1m", "2026-01-31"), "2026-02-28", "a short month clamps");
  assert.equal(parseDue("nextmon", "2026-11-23"), "2026-11-30", "from a Monday, the Monday of next week");
});

test("the due date of a line", () => {
  assert.equal(dueOfText("a #due:2026-12-01 b", SAT), "2026-12-01");
  assert.equal(dueOfText("a #due:fri", SAT), "2026-11-27");
  assert.equal(dueOfText("a", SAT), "");
});

test("due chips: only real choices", () => {
  assert.equal(dueWord("today"), "today");
  assert.equal(dueWord("mon"), "mon");
  assert.equal(dueWord("2026-11-24"), "2026-11-24");
  assert.equal(dueWord("2026-02-30"), "");
  assert.equal(dueWord("soon"), "");
  assert.equal(dueWord(""), "");
});

const { fallbackColor, TAG_PALETTE, completedNames, selectedNames } = await import('../phone/compose.js');
test('phone tag colours use the approved palette and remain stable without PC data', () => {
  assert.equal(fallbackColor('work'), '#62B8E8');
  assert.equal(fallbackColor('Work'), fallbackColor('work'));
  assert.ok(new Set(['test', 'garden', 'shopping', 'work', 'home', 'spec'].map(fallbackColor)).size >= 4);
  for (const n of ['test', 'family', 'Books']) assert.ok(TAG_PALETTE.includes(fallbackColor(n)));
});
test('completed typed tags are selected immediately, deduplicated, and displace popular tags', () => {
  const sticky = ['Home'];
  const typed = completedNames('Get plants #Garden #garden +Eva #unfinished', '#');
  assert.deepEqual(typed, ['Garden']);
  const selected = selectedNames(sticky, typed);
  assert.deepEqual(selected, ['Home', 'Garden']);
  assert.deepEqual(sticky, ['Home'], 'one-shot typed tags do not become sticky');
  const { slots, hidden } = pickSlots({ pool: ['Popular', 'Other', 'Home'], selected, recent: ['Popular'], n: 2 });
  assert.deepEqual(slots, ['Home', 'Garden']);
  assert.equal(hidden, 0);
  assert.deepEqual(completedNames('Get plants #Garden', '#'), []);
  assert.deepEqual(completedNames('Get plants #Garden ', '#'), ['Garden']);
  assert.deepEqual(completedNames('Get plants ', '#'), [], 'deleting a token clears its one-shot selection');
  assert.deepEqual(completedNames('#important #due:fri +Eva ', '#'), []);
  assert.deepEqual(completedNames('#important #due:fri +Eva ', '+'), ['Eva']);
});
