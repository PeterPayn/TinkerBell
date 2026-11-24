// The Spark line syntax, shared by the capture bar and the phone import so both read a line the same way.
//   #tag  #inbox  #private  #important  #due:fri  #every:mon     (people: see people.ts)
import { api, type Rule, type Tag } from "./api";
import { dayKey } from "../../../phone/snooze.js";
import { systemWord } from "../../../phone/compose.js";
import { composeText, minusNames, plusNames } from "./persons";

export type Pending = { name: string; tag: Tag | null; smart?: "inbox" | "private" | "important" | "due" | "every"; date?: string; rule?: Rule };

// A `#word` that is a smart tag (`#inbox`, `#private`, `#important`, `#due:fri`, `#every:mon`), or null.
// A due or every word that cannot be read comes back without a date or rule.
export async function smartOf(name: string): Promise<Pending | null> {
  const low = name.toLowerCase();
  const kind = systemWord(name); // one list for PC and phone (phone/compose.js)
  if (kind === "review") return { name, tag: null, smart: "inbox" }; // #review is the new name, #inbox still works
  if (kind === "private" || kind === "important") return { name, tag: null, smart: kind };
  if (kind === "due") {
    const date = await api.parseDue(low.slice(4), dayKey(await api.now()));
    // An unreadable date word sets nothing, but it is still a system word: never a personal tag (#44).
    return date ? { name, tag: null, smart: "due", date } : { name, tag: null, smart: "due" };
  }
  if (kind === "every") {
    const rule = await api.parseRepeat(low.slice(6), dayKey(await api.now()));
    return rule ? { name, tag: null, smart: "every", rule } : { name, tag: null, smart: "every" };
  }
  return null;
}

// Names of the `#word` tokens in a line. Without `last`, a token still being
// typed (no space after it yet) is left out.
export function tokenNames(text: string, last: boolean): string[] {
  const names: string[] = [];
  for (const m of text.matchAll(/(?<=^|\s)#([^\s#]+)/g)) {
    if (!last && m.index + m[0].length === text.length) continue;
    if (!names.some((n) => n.toLowerCase() === m[1].toLowerCase())) names.push(m[1]);
  }
  return names;
}

export const stripTokens = (text: string) => text.replace(/(?<=^|\s)#[^\s#]+\s?/g, "").trim();

/** Read a capture field once for Spark and the main window's New entry row. */
export function readCaptureLine(raw: string, activeNames: string[], editing = false) {
  const names = editing ? [] : tokenNames(raw, true);
  const plus = editing ? [] : plusNames(raw, true);
  const off = editing ? [] : minusNames(raw, true, activeNames).map((n) => n.toLowerCase());
  const cut = raw.indexOf("\n");
  const title = cut < 0 ? raw : raw.slice(0, cut);
  const description = cut < 0 ? "" : raw.slice(cut + 1).split("\n")
    .map((line) => editing ? line : composeText(stripTokens(line), activeNames))
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const text = (editing ? title : composeText(stripTokens(title), activeNames)).trim();
  return { text, description, names, plus, off };
}

/** Resolve typed words and sticky chips with the same rules in both capture fields. */
export async function resolveCaptureTokens(options: {
  names: string[]; plus: string[]; off: string[];
  tagIds: number[]; persons: { id: number; name: string }[];
  private: boolean; inbox: boolean; important: boolean; due: string | null;
}) {
  const tagIds = [...options.tagIds];
  const personIds = options.persons.filter((p) => !options.off.includes(p.name.toLowerCase())).map((p) => p.id);
  let asPrivate = options.private, asInbox = options.inbox, asImportant = options.important;
  let dueDate = options.due;
  let repeat: Rule | null = null;
  for (const name of options.names) {
    const smart = await smartOf(name);
    if (smart?.smart === "inbox") asInbox = true;
    else if (smart?.smart === "private") asPrivate = true;
    else if (smart?.smart === "important") asImportant = true;
    else if (smart?.smart === "due") dueDate = smart.date ?? dueDate;
    else if (smart?.smart === "every") repeat = smart.rule ?? repeat;
    else {
      const tag = await api.findOrCreateTag(name);
      if (!tagIds.includes(tag.id)) tagIds.push(tag.id);
    }
  }
  for (const name of options.plus) {
    const person = await api.findOrCreatePerson(name);
    if (!personIds.includes(person.id)) personIds.push(person.id);
  }
  return { tagIds, personIds, asPrivate, asInbox, asImportant, dueDate, repeat };
}
