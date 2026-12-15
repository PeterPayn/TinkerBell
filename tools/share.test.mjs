// AT2b: the shared-content helpers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sharedOf, newTaskOf, appendNotes, summaryOf, TITLE_MAX } from "../phone/share.js";

const item = (o = {}) => ({ name: "pic.jpg", type: "image/jpeg", path: "share/1-0-pic.jpg", size: 10, ...o });

test("nothing usable gives null; paths outside share/ are dropped", () => {
  assert.equal(sharedOf(null), null);
  assert.equal(sharedOf({ items: [], text: "  ", subject: "" }), null);
  assert.equal(sharedOf({ items: [item({ path: "attachments/x" }), item({ path: "share/../x" })] }), null);
  assert.equal(sharedOf({ items: [item()] }).items.length, 1);
});

test("a short text becomes the title; a link with a subject keeps the link in the notes", () => {
  assert.deepEqual(newTaskOf(sharedOf({ text: "Call the dentist" })), { title: "Call the dentist", notes: "" });
  assert.deepEqual(newTaskOf(sharedOf({ text: "https://example.org/a", subject: "A page" })), { title: "A page", notes: "https://example.org/a" });
});

test("a long or multi-line text: first line is the title, all of it goes to the notes", () => {
  const t = newTaskOf(sharedOf({ text: "First line\nSecond line" }));
  assert.equal(t.title, "First line");
  assert.equal(t.notes, "First line\nSecond line");
  const long = newTaskOf(sharedOf({ text: "x".repeat(300) }));
  assert.equal(long.title.length, TITLE_MAX);
  assert.equal(long.notes.length, 300);
});

test("files only: the file name, or a count", () => {
  assert.equal(newTaskOf(sharedOf({ items: [item()] })).title, "pic.jpg");
  assert.equal(newTaskOf(sharedOf({ items: [item(), item({ path: "share/2-pic.jpg" })] })).title, "2 shared files");
});

test("appendNotes adds below the notes once", () => {
  const s = sharedOf({ text: "https://example.org", subject: "Page" });
  const once = appendNotes("mine", s);
  assert.equal(once, "mine\nPage\nhttps://example.org");
  assert.equal(appendNotes(once, s), once);
  assert.equal(appendNotes("", sharedOf({ items: [item()] })), "");
});

test("the summary names what arrived", () => {
  assert.equal(summaryOf(sharedOf({ items: [item()] })), "pic.jpg");
  assert.equal(summaryOf(sharedOf({ items: [item(), item({ path: "share/b" })], text: "hi" })), "2 files and text");
  assert.equal(summaryOf(sharedOf({ text: "hello" })), "hello");
});
