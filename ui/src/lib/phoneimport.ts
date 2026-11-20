// Import of lines handed over from the phone (Pocket Spark). Each line goes through the
// same reading as a line typed in Spark; the phone id and time are kept (docs/phone-capture.md).
import { api, type Rule } from "./api";
import { composeText, plusNames } from "./persons";
import { smartOf, stripTokens, tokenNames } from "./spark";
import { dayKey, fromInputDate } from "./snooze";

/** Every imported phone line gets this tag and the Inbox flag, so it is reviewed before it is trusted. */
export const PHONE_DROP_TAG = "PhoneDrop";

/** `done`: epoch ms when the line was ticked off on the phone (it then arrives done, not in the Inbox). */
export type PhoneLine = { id: string; text: string; created: number; done?: number | null };
/** `importedDone`: how many of the imported lines arrived already done. */
/** `changed`: how many laptop entries the phone set to Waiting, Important or a snooze time. */
export type ImportResult = { imported: number; importedDone: number; already: number; failed: number; done: number; changed: number };
export type PhoneChange = { id: number; field: string; value: string };

export function importMessage(r: ImportResult): string {
  const parts: string[] = [];
  if (r.imported > 0 || (r.already === 0 && r.failed === 0 && r.done === 0 && r.changed === 0)) {
    parts.push(`${r.imported} imported` + (r.importedDone > 0 ? ` (${r.importedDone} done)` : ""));
  }
  if (r.already > 0) parts.push(`${r.already} already there`);
  if (r.done > 0) parts.push(`${r.done} marked done`);
  if (r.changed > 0) parts.push(`${r.changed} ${r.changed === 1 ? "entry" : "entries"} updated`);
  if (r.failed > 0) parts.push(`${r.failed} could not be saved, scan again`);
  return parts.join(", ");
}

async function importLine(l: PhoneLine): Promise<boolean> {
  const names = tokenNames(l.text, true);
  const text = composeText(stripTokens(l.text), []).trim();
  if (!text) return false; // a line of only tags has nothing to save
  const tagIds: number[] = [];
  let priv = false;
  const closed = !!l.done; // a line ticked off on the phone arrives done and skips the Inbox
  const inbox = !closed; // other phone lines always stay in the Inbox, even with tags
  let important = false;
  let due: string | null = null;
  let repeat: Rule | null = null;
  for (const name of names) {
    const smart = await smartOf(name);
    if (smart?.smart === "inbox") continue; // already implied
    else if (smart?.smart === "private") priv = true;
    else if (smart?.smart === "important") important = true;
    else if (smart?.smart === "due") due = smart.date ?? due;
    else if (smart?.smart === "every") repeat = smart.rule ?? null;
    else {
      const tag = await api.findOrCreateTag(name);
      if (!tagIds.includes(tag.id)) tagIds.push(tag.id);
    }
  }
  const drop = await api.findOrCreateTag(PHONE_DROP_TAG);
  if (!tagIds.includes(drop.id)) tagIds.push(drop.id);
  const personIds: number[] = [];
  for (const name of plusNames(l.text, true)) {
    const person = await api.findOrCreatePerson(name);
    if (!personIds.includes(person.id)) personIds.push(person.id);
  }
  const made = await api.createEntry(text, tagIds, priv, inbox, due ? fromInputDate(due) : null, personIds, important, {
    id: l.id,
    created: Math.floor(l.created / 1000),
    doneAt: closed ? Math.floor((l.done as number) / 1000) : null,
  });
  if (repeat && !closed) await api.setRecurrence(made.id, repeat, dayKey(await api.now()));
  return true;
}

/** `done`: ids of laptop entries the phone ticked off; they are marked done here. */
export async function importPhoneLines(lines: PhoneLine[], done: number[] = [], changes: PhoneChange[] = []): Promise<ImportResult> {
  const unique = lines.filter((l, i) => lines.findIndex((x) => x.id === l.id) === i);
  const seen = new Set(await api.phoneSeen(unique.map((l) => l.id)));
  const result: ImportResult = { imported: 0, importedDone: 0, already: 0, failed: 0, done: 0, changed: 0 };
  for (const l of unique) {
    if (seen.has(l.id)) {
      // Imported before. If it was ticked off since, the imported entry is closed now.
      if (l.done && (await api.phoneCloseSeen(l.id, Math.floor(l.done / 1000)))) result.done += 1;
      else result.already += 1;
      continue;
    }
    try {
      if (await importLine(l)) {
        result.imported += 1;
        if (l.done) result.importedDone += 1;
      }
    } catch {
      result.failed += 1;
    }
  }
  if (done.length > 0) result.done = await api.phoneDone(done);
  if (changes.length > 0) result.changed = await api.phoneApply(changes);
  return result;
}