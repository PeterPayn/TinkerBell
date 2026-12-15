// AT2: attachment records, labels and the sweep rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { attachmentRecord, addAttachment, removeAttachment, restoreAttachment, kindOf, canPreview, noteOf, humanSize, isLarge, sweepPlan, LARGE_BYTES, GRACE_DAYS } from "../phone/attach.js";

const rec = (o = {}) => attachmentRecord({ name: "Plan.pdf", type: "application/pdf", size: 2048, sha256: "ab".repeat(32), now: 100, ...o });

test("a record points at one file named by its hash", () => {
  const r = rec({ name: "a/b:c.pdf" });
  assert.equal(r.file, "attachments/" + "ab".repeat(32));
  assert.equal(r.name, "a_b_c.pdf");
  assert.equal(r.local, true);
});

test("the same file is added once per task; remove and restore keep the place", () => {
  const t = { attachments: [] };
  assert.equal(addAttachment(t, rec()), true);
  assert.equal(addAttachment(t, rec({ name: "copy.pdf" })), false);
  addAttachment(t, rec({ sha256: "cd".repeat(32), name: "x.txt" }));
  const { gone, index } = removeAttachment(t, t.attachments[0].uid);
  assert.equal(t.attachments.length, 1);
  restoreAttachment(t, gone, index);
  assert.deepEqual(t.attachments.map((a) => a.name), ["Plan.pdf", "x.txt"]);
  assert.equal(removeAttachment(t, "nope"), null);
});

test("kinds, previews and notes", () => {
  assert.equal(kindOf({ type: "image/png" }), "image");
  assert.equal(kindOf({ name: "scan.JPG" }), "image");
  assert.equal(kindOf({ name: "a.pdf" }), "pdf");
  assert.equal(kindOf({ name: "a.docx" }), "file");
  assert.ok(canPreview(rec({ type: "image/png", size: 1000 })));
  assert.ok(!canPreview(rec({ type: "image/png", size: 9 * 1048576 })));
  assert.ok(!canPreview({ name: "x.png", size: 10 }), "a PC record has no file here");
  assert.equal(noteOf({ name: "x.pdf", size: 3000 }), "On the PC, not synced · 3 KB");
  assert.equal(noteOf(rec()), "2 KB");
});

test("sizes and the large-file note", () => {
  assert.equal(humanSize(500), "500 B");
  assert.equal(humanSize(1536), "2 KB");
  assert.equal(humanSize(5 * 1048576), "5.0 MB");
  assert.equal(humanSize(30 * 1048576), "30 MB");
  assert.ok(isLarge(LARGE_BYTES + 1) && !isLarge(LARGE_BYTES));
});

test("a file nobody uses goes only after the grace days", () => {
  const day = 86400, used = rec(), tasks = [{ attachments: [used] }, { attachments: [] }];
  let p = sweepPlan([used.file, "attachments/orphan"], tasks, {}, 1000);
  assert.deepEqual(p.remove, []);
  assert.deepEqual(p.grace, { "attachments/orphan": 1000 });
  p = sweepPlan([used.file, "attachments/orphan"], tasks, p.grace, 1000 + (GRACE_DAYS - 1) * day);
  assert.deepEqual(p.remove, []);
  p = sweepPlan([used.file, "attachments/orphan"], tasks, p.grace, 1000 + GRACE_DAYS * day);
  assert.deepEqual(p.remove, ["attachments/orphan"]);
  // A task takes the file again: the wait is over.
  tasks.push({ attachments: [{ file: "attachments/orphan" }] });
  assert.deepEqual(sweepPlan(["attachments/orphan"], tasks, { "attachments/orphan": 1 }, 1000 + 99 * day), { remove: [], grace: {} });
});
