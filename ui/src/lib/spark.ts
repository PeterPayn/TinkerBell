// The Spark line syntax, shared by the capture bar and the phone import so both read a line the same way.
//   #tag  #inbox  #private  #important  #due:fri  #every:mon     (people: see people.ts)
import { api, type Rule, type Tag } from "./api";
import { dayKey } from "../../../phone/snooze.js";
import { systemWord } from "../../../phone/compose.js";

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
