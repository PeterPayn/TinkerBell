// PF5: style setting and tag/person/folder management on the phone document.
import { test } from "node:test";
import assert from "node:assert/strict";
import { styleOf, styleChosen, canManage, setStyle, renameName, deleteName, setHidden, setColor, setFolder,
  addFolder, renameFolder, deleteFolder, namesWithUse, managedRows, infoOf } from "../phone/lists.js";

const task = (id, tags = [], persons = []) => ({ id, text: "t" + id, tags, persons, modified_at: 1, sync: { phone_changed: 1 } });
const doc = () => ({
  settings: {}, laptop: { tags: [], persons: [], dbId: null }, mine: { tags: [], persons: [] }, compose: { tags: [], persons: [] },
  tasks: [task(1, ["home", "Work"], ["Sam"]), task(2, ["work"], []), task(3, [], ["Sam", "Kim"])],
});

test("style: chosen wins; unasked is companion once a PC sent lists, else standalone", () => {
  const d = doc();
  assert.equal(styleOf(d), "standalone");
  assert.ok(!styleChosen(d));
  d.laptop.tags = [{ name: "home" }];
  assert.equal(styleOf(d), "companion");
  assert.ok(!canManage(d));
  setStyle(d, "standalone");
  assert.ok(styleChosen(d) && canManage(d));
  setStyle(d, "companion");
  assert.equal(styleOf(d), "companion");
  assert.throws(() => setStyle(d, "other"));
});

test("switching style changes nothing in the data", () => {
  const d = doc();
  const before = JSON.stringify(d.tasks);
  setStyle(d, "companion"); setStyle(d, "standalone");
  assert.equal(JSON.stringify(d.tasks), before);
});

test("names are listed once, case-insensitively, with their use", () => {
  const d = doc();
  assert.deepEqual(namesWithUse(d, "tags"), [{ name: "home", uses: 1 }, { name: "Work", uses: 2 }]);
  assert.deepEqual(namesWithUse(d, "persons"), [{ name: "Kim", uses: 1 }, { name: "Sam", uses: 2 }]);
});

test("rename changes tasks, lists and extras, and marks the tasks changed", () => {
  const d = doc();
  d.mine.tags = ["work"]; d.compose.tags = ["Work"]; d.laptop.tags = [{ name: "work", color: "#112233" }, "home"];
  setHidden(d, "tags", "work", true);
  const r = renameName(d, "tags", "work", "job", 50);
  assert.deepEqual(r, { ok: true, changed: 2 });
  assert.deepEqual(d.tasks[0].tags, ["home", "job"]);
  assert.deepEqual(d.tasks[1].tags, ["job"]);
  assert.deepEqual([d.mine.tags, d.compose.tags], [["job"], ["job"]]);
  assert.deepEqual(d.laptop.tags, [{ name: "job", color: "#112233" }, "home"]);
  assert.equal(d.tasks[1].modified_at, 50);
  assert.equal(d.tasks[1].sync.phone_changed, 50_000);
  assert.equal(d.tasks[2].modified_at, 1, "an untouched task stays");
  assert.ok(infoOf(d, "tags", "job").hidden);
  assert.ok(!infoOf(d, "tags", "work").hidden);
});

test("rename can change only the case, and refuses clashes and bad names", () => {
  const d = doc();
  assert.equal(renameName(d, "tags", "home", "Home", 5).ok, true);
  assert.deepEqual(d.tasks[0].tags, ["Home", "Work"]);
  assert.match(renameName(d, "tags", "Home", "work", 5).error, /already exists/);
  assert.match(renameName(d, "tags", "Home", "two words", 5).error, /one word/);
  assert.match(renameName(d, "persons", "Sam", "+Pat Q", 5).error, /one word/);
  assert.equal(renameName(d, "persons", "Sam", "+Pat", 5).ok, true);
  assert.deepEqual(d.tasks[2].persons, ["Pat", "Kim"]);
});

test("renaming into a name that exists on another task is refused", () => {
  const d = doc();
  d.tasks[0].tags = ["a", "b"];
  assert.match(renameName(d, "tags", "a", "b", 5).error, /already exists/);
});

test("delete removes the name from every task and list; unused tasks stay", () => {
  const d = doc();
  d.laptop.tags = [{ name: "Work" }]; d.mine.tags = ["work"];
  setColor(d, "Work", "#aabbcc");
  assert.equal(deleteName(d, "tags", "work", 9), 2);
  assert.deepEqual(d.tasks.map((t) => t.tags), [["home"], [], []]);
  assert.deepEqual([d.laptop.tags, d.mine.tags], [[], []]);
  assert.equal(infoOf(d, "tags", "work").color, "");
  assert.equal(d.tasks.length, 3);
});

test("colour accepts only a hex colour; hide toggles; empty extras are dropped", () => {
  const d = doc();
  setColor(d, "home", "#AABBCC");
  assert.equal(infoOf(d, "tags", "home").color, "#AABBCC");
  setColor(d, "home", "red");
  assert.equal(infoOf(d, "tags", "home").color, "");
  setHidden(d, "persons", "Kim", true);
  assert.ok(infoOf(d, "persons", "Kim").hidden);
  setHidden(d, "persons", "Kim", false);
  assert.deepEqual(d.listInfo.persons, {});
});

test("folders: add, rename, file, group, delete (members become unfiled)", () => {
  const d = doc();
  assert.match(addFolder(d, "  ", "f1").error, /needs a name/);
  assert.equal(addFolder(d, "Home life", "f1").ok, true);
  assert.match(addFolder(d, "home LIFE", "f2").error, /already exists/);
  setFolder(d, "tags", "home", "f1");
  setFolder(d, "tags", "Work", "nope");
  const rows = managedRows(d, "tags");
  assert.deepEqual(rows.map((g) => [g.folder?.name ?? null, g.rows.map((r) => r.name)]), [["Home life", ["home"]], [null, ["Work"]]]);
  assert.equal(renameFolder(d, "f1", "House").ok, true);
  assert.match(renameFolder(d, "gone", "X").error, /gone/);
  deleteFolder(d, "f1");
  assert.deepEqual(managedRows(d, "tags").map((g) => g.rows.length), [2]);
  assert.deepEqual(d.listInfo.tags, {});
});
