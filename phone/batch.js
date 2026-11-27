// LLM batch (LB1): the prompt TinkerBell copies, and the reader for the answer pasted back.
// Shared by TinkerBell and TinkerBell Pocket, so both read a paste the same way. Pure text work, no calls.
// The prompts carry no app data at all (no tags, people, entries or dates): nothing leaves the app.
// Each entry line keeps its Spark words (#tag, +Name, #due:fri ...); the app reads them with its usual capture rules.

import { withTokens, parseDue } from "./compose.js";

export const BATCH_HEAD = "TINKERBELL BATCH v1";

const FORMAT = `${BATCH_HEAD}
- Short entry text #tag +Name #due:fri
  > Optional detail line
- Next entry text
END

Rules:
- One entry per "- " line. Keep the text short, one line, an action where possible.
- Details go on "  > " lines under their entry: as many as needed, or none.
- Words at the end of an entry line:
  #word        a tag, one word without spaces, e.g. #rfi
  +Name        a person, e.g. +Frank, or +"Anna Schmidt" for two words
  #due:WHEN    a due date: today, tomorrow, a weekday (fri), nextweek, nextfri, 3d, 2w, 1m, or YYYY-MM-DD
  #every:WHEN  a repeat: day, weekdays, a weekday (monday) or month
  #important   only for urgent or critical items
  #private     only for personal or sensitive items
- Add a tag, person or date only when the material clearly gives it. Do not invent any.
- Write nothing outside the block: no heading, no explanation, no code fence.`;

/** The prompt behind "Copy prompt". `wish` is the optional "what I want" line. */
export function batchPrompt(wish = "") {
  const want = wish.trim() ? `\nWhat I want: ${wish.trim()}\n` : "";
  return `You turn my material into to-do entries for my task app, TinkerBell.
${want}
Write one entry per task, idea or follow-up in my material.
Answer with exactly one block in this format:

${FORMAT}

My material follows after the MATERIAL line. If nothing follows it, reply only "Ready" and wait for it.

--- MATERIAL ---
`;
}

/** The prompt behind "Copy fix prompt": the lines that failed, why, and the format again. */
export function fixPrompt(problems) {
  const list = problems.map((p, i) => `${i + 1}. ${JSON.stringify(p.raw)}: ${p.reason}`).join("\n");
  return `My task app TinkerBell could not read these lines of a ${BATCH_HEAD} block:

${list}

Rewrite only these entries, keep their meaning, and answer with exactly one block in this format:

${FORMAT}`;
}

// A list mark an LLM may use instead of "- ": "* ", "• ", "1. ", "1) ", and a "[ ]" or "[x]" box after it.
const ITEM = /^\s*(?:[-*•]|\d{1,3}[.)])\s+(?:\[[ xX]?\]\s+)?(.*)$/u;
const DETAIL = /^\s*>\s?(.*)$/u;
const FENCE = /^\s*(?:```|~~~)/u;
const HEAD = /^[\s*_`#>]*TINKERBELL\s+BATCH\b/iu;
const END = /^[\s*_`]*END[\s*_`]*$/u;
// Spark words, as in the capture line: #word, +Name or +"Two Words".
const WORDS = /(?<=^|\s)(?:#[^\s#]+|\+(?:"[^"]+"|\p{L}[\p{L}\p{N}_'’-]*))/gu;

/** The entry text without its Spark words: empty means a line of words only. */
export const bareText = (line) => line.replace(WORDS, " ").replace(/\s+/g, " ").trim();

/** Duplicate key of one entry: its line and details, case and spacing ignored. */
export const batchKey = (item) => [item.line, ...item.details].join("\n").toLowerCase().replace(/[ \t]+/g, " ").trim();

/**
 * Read a pasted answer. Without a `TINKERBELL BATCH` line the whole paste is read, so nothing is dropped unseen.
 * Returns the entries (`line` keeps its Spark words, `details` the `>` lines) and the problems: lines that are
 * not an entry, a detail without an entry, or an entry with no text. A problem line makes no entry.
 */
export function parseBatch(text) {
  const lines = String(text ?? "").replace(/^﻿/u, "").split(/\r?\n/u);
  const start = lines.findIndex((l) => HEAD.test(l));
  const items = [];
  const problems = [];
  let current = null;
  for (let i = start + 1; i < lines.length; i++) {
    const raw = lines[i];
    if (END.test(raw)) break;
    if (!raw.trim() || FENCE.test(raw)) continue;
    const item = ITEM.exec(raw);
    if (item) {
      current = null;
      const line = item[1].trim().replace(/[“”„‟]/gu, '"'); // curly quotes from a chatbot: +"Two Words" still reads as one name
      if (!bareText(line)) problems.push({ raw: raw.trim(), reason: "the entry has no text, only tags or people" });
      else items.push((current = { line, details: [] }));
      continue;
    }
    const detail = DETAIL.exec(raw);
    if (detail) {
      if (current) current.details.push(detail[1].trimEnd());
      else problems.push({ raw: raw.trim(), reason: "a detail line without an entry above it" });
      continue;
    }
    current = null;
    problems.push({ raw: raw.trim(), reason: 'not an entry line (entries start with "- ")' });
  }
  return { found: start >= 0, items, problems };
}

/** The same-tag test for a pasted #word (LB4): case, spaces, dashes and underscores do not count. */
export const tagKey = (name) => String(name).toLowerCase().replace(/[\s_\-–—]+/gu, "");

const SYSTEM_WORDS = new Set(["inbox", "private", "important", "review", "done"]);

/**
 * Writes the plain #words of an entry line in the spelling of the tag that exists already (LB4), so `#RFI`, `#Rfi`,
 * `#project_x` and `#Project-X` land on one tag. The LLM never sees the person's tag names, so this is the only
 * place where the match can happen. `names` lists the tags known so far; a word that matches none is added to it,
 * so the next line of the same paste spells it the same way. A word that matches two tags, a tag with spaces, a
 * system word and `#due:`/`#every:` words are left as typed.
 */
export function alignTags(line, names) {
  return String(line).replace(/(?<=^|\s)#([^\s#:]+)(?=\s|$)/gu, (all, word) => {
    const key = tagKey(word);
    if (!key || SYSTEM_WORDS.has(key)) return all;
    const hits = names.filter((n) => !/\s/u.test(n) && tagKey(n) === key);
    if (!hits.length) { names.push(word); return all; }
    const exact = hits.find((n) => n === word);
    const one = exact ?? (hits.length === 1 ? hits[0] : null);
    return one ? "#" + one : all;
  });
}

/**
 * Pocket (LB3): the phone lines a paste makes. Each entry line keeps its own words and gets the batch chips on top
 * (`withTokens`: a tag or person in the line counts once, the line's own #due: wins over the chip's). The details
 * become the line's description, which syncs to the PC. `known` holds the duplicate keys already on the
 * phone; an entry whose key is known, or repeats inside the paste, makes no line.
 */
export function batchLines(items, chips = {}, known = new Set(), tagNames = []) {
  const seen = new Set(known);
  const names = [...tagNames, ...(chips.tags ?? [])];
  const lines = [];
  let skipped = 0;
  for (const item of items) {
    const key = batchKey(item);
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);
    lines.push({ key, text: withTokens(alignTags(item.line, names), chips), description: item.details.join("\n").trim() });
  }
  return { lines, skipped };
}

const EVERY = /^(?:day|daily|weekdays|workdays|week|weekly|month|monthly|sun|sunday|mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday)$/;

/** The note for an unreadable `#due:`/`#every:` word; `name` is the word without the "#" (due:eow). One wording for PC and phone. */
export const unreadable = (name) => `not understood: #${name}`;

/** The unreadable `#due:`/`#every:` words of an entry line, as names (due:eow). The PC asks its core; this mirrors the same grammar. */
export function badWords(line, today) {
  const bad = [];
  for (const m of String(line).matchAll(/(?<=^|\s)#([^\s#]+)/gu)) {
    const low = m[1].toLowerCase();
    if (low.startsWith("due:") && !parseDue(low.slice(4), today)) bad.push(m[1]);
    else if (low.startsWith("every:") && !EVERY.test(low.slice(6).trim())) bad.push(m[1]);
  }
  return bad;
}

/** The line without the given `#words` (names without the "#"). */
export function withoutWords(line, names) {
  const drop = new Set(names.map((n) => n.toLowerCase()));
  return String(line)
    .replace(/(?<=^|\s)#([^\s#]+)/gu, (all, w) => (drop.has(w.toLowerCase()) ? "\u0000" : all))
    .replace(/\s*\u0000/gu, "")
    .trim();
}

/**
 * The one rule for an entry with unreadable `#due:`/`#every:` words (LB4b): the entry is made without them, and each
 * word is a note in `problems` ("not understood: #due:eow"). Returns the entry to make.
 */
export function dropBadWords(item, names, problems) {
  if (!names.length) return item;
  for (const name of names) problems.push({ raw: `- ${item.line}`, reason: unreadable(name) });
  return { ...item, line: withoutWords(item.line, names) };
}

/** `parseBatch` plus the word check: an entry with an unreadable `#due:`/`#every:` is made without that word. */
export function readBatch(text, today) {
  const parsed = parseBatch(text);
  const problems = [...parsed.problems];
  const items = parsed.items.map((item) => dropBadWords(item, badWords(item.line, today), problems));
  return { found: parsed.found, items, problems };
}
