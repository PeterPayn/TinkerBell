import test from "node:test";
import assert from "node:assert/strict";
import { uploadAttachment } from "../ui/src/lib/attachmentUpload.ts";

test("large file is sent in bounded ordered chunks before committing the captured task", async () => {
  const file = new File([new Uint8Array(600 * 1024).fill(41)], "guide.pdf");
  let selected = 7;
  const calls = [];
  let active = 0;
  const result = await uploadAttachment(async (name, args) => {
    assert.equal(active++, 0, "chunks must be awaited");
    await Promise.resolve();
    calls.push({ name, args });
    selected = 8;
    active--;
    return name.endsWith("start") ? "token" : name.endsWith("finish") ? { uid: "stored" } : null;
  }, selected, file);
  assert.deepEqual(result, { uid: "stored" });
  assert.equal(calls[0].args.id, 7);
  assert.equal(selected, 8);
  assert.deepEqual(calls.slice(1, -1).map(c => [c.args.offset, c.args.bytes.length]), [
    [0, 256 * 1024], [256 * 1024, 256 * 1024], [512 * 1024, 88 * 1024],
  ]);
  assert.equal(calls.at(-1).name, "attachment_upload_finish");
});
test("failed chunk cancels temporary data, keeps the original error and never commits", async () => {
  const calls = [];
  const original = new Error("disk full");
  const file = new File([new Uint8Array(600 * 1024)], "guide.pdf");
  await assert.rejects(uploadAttachment(async (name, args) => {
    calls.push(name);
    if (name.endsWith("start")) return "token";
    if (name.endsWith("chunk") && args.offset) throw original;
    if (name.endsWith("cancel")) throw new Error("cleanup failed");
  }, 7, file), e => e === original);
  assert.equal(calls.includes("attachment_upload_finish"), false);
  assert.equal(calls.at(-1), "attachment_upload_cancel");
  assert.equal(file.size, 600 * 1024);
});
test("empty files commit without a fabricated content chunk", async () => {
  const calls = [];
  await uploadAttachment(async name => { calls.push(name); return "token"; }, 1, new File([], "empty.txt"));
  assert.deepEqual(calls, ["attachment_upload_start", "attachment_upload_finish"]);
});
