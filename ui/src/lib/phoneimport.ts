// Import of lines handed over from the phone (TinkerBell Pocket). Each line goes through the
// same reading as a line typed in Spark; the phone id and time are kept (docs/phone-capture.md).
import type { SyncReport } from "../../../phone/sync.js";
import { api, type PhoneConflict, type PhoneSyncItem, type Rule } from "./api";
import { composeText, plusNames } from "./persons";
import { smartOf, stripTokens, tokenNames } from "./spark";
import { dayKey, fromInputDate } from "../../../phone/snooze.js";

/** Every imported phone line gets this tag and the Review flag, so it is reviewed before it is trusted. */
export const PHONE_DROP_TAG = "FromPhone";

/** What the sync message did (PF3): the report, who sent it, and how many differences wait in the Decide popup. */
export type SyncResult = { device: string; name: string; report: SyncReport; open: number };
/** What the Phone screen shows after a scan: a big green Received with the counts, or a red Incomplete with the reason, plus the new tasks. */
export type Received = { ok: boolean; headline: string; problem: string; titles: string[]; sync?: SyncResult };

/**
 * `done`: epoch ms when the line was ticked off on the phone (it then arrives done, not in the Inbox).
 * From payload v6 a line also has `state` (open | done | dropped; dropped is an old phone's delete), `at` (epoch ms of the phone's last change) and `note`.
 */
export type PhoneLine = { id: string; text: string; created: number; done?: number | null; state?: string; at?: number; note?: string };
/** A laptop task the phone changed (payload v6). `base` and `at`: base is epoch seconds, at epoch ms. */
export type PhoneTask = { id: number; base: number; at: number; state: string; important: boolean; snooze: number | null; note: string; text: string };
/** `importedDone`: how many of the imported lines arrived already done. */
/** `changed`: how many tasks were updated from the phone. `kept`: decided for the laptop version. `skipped`: left undecided. */
/** `stale`: the phone's copy of the laptop data is out of date (it needs a new Send to phone). */
export type ImportResult = { titles: string[]; imported: number; importedDone: number; already: number; failed: number; done: number; changed: number; kept: number; skipped: number; stale: boolean; foreign?: boolean };
export type PhoneChange = { id: number; field: string; value: string };
/** `stamp` and `held` (payload v6): what the phone last received from the laptop. No stamp: an older phone page. */
export type PhoneCopy = { stamp?: string | null; dbId?: string | null; held?: [number, number][]; wins?: [string, number][] };
export type PhoneBatch = { lines: PhoneLine[]; done?: number[]; changes?: PhoneChange[]; tasks?: PhoneTask[]; exe?: string | null; app?: string } & PhoneCopy;

export function importMessage(r: ImportResult): string {
  const parts: string[] = [];
  if (r.imported > 0 || (r.already === 0 && r.failed === 0 && r.done === 0 && r.changed === 0 && r.kept === 0 && r.skipped === 0)) {
    parts.push(`${r.imported} imported` + (r.importedDone > 0 ? ` (${r.importedDone} done)` : ""));
  }
  if (r.already > 0) parts.push(`${r.already} already there`);
  if (r.done > 0) parts.push(`${r.done} marked done`);
  if (r.changed > 0) parts.push(`${r.changed} ${r.changed === 1 ? "entry" : "entries"} updated`);
  if (r.kept > 0) parts.push(`${r.kept} kept as on the laptop`);
  if (r.skipped > 0) parts.push(`${r.skipped} left undecided, answer Not yet on the phone`);
  if (r.failed > 0) parts.push(`${r.failed} could not be saved, scan again`);
  if (r.foreign) parts.push("these phone tasks came from another database");
  if (r.stale) parts.push("the phone is out of date: use Send to phone, then Get from PC");
  return parts.join(", ");
}

const lineText = (raw: string) => composeText(stripTokens(raw), []).trim();

async function importLine(l: PhoneLine): Promise<boolean> {
  const names = tokenNames(l.text, true);
  const text = lineText(l.text);
  if (!text) return false; // a line of only tags has nothing to save
  const tagIds: number[] = [];
  let priv = false;
  const deleted = l.state === "dropped"; // an old phone's dropped line arrives done and deleted (restorable)
  const closed = !!l.done || deleted; // a line ticked off on the phone arrives done and skips the Inbox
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
    else if (smart?.smart === "every") repeat = smart.rule ?? repeat;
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
  // One core call: entry, repeat, status, note and the phone mapping in one transaction.
  await api.importPhoneLine({
    phone_id: l.id,
    text,
    tag_ids: tagIds,
    person_ids: personIds,
    private: priv,
    inbox,
    important,
    follow_up_at: due ? fromInputDate(due) : null,
    repeat: repeat && !closed ? repeat : null,
    today: repeat && !closed ? dayKey(await api.now()) : null,
    created: Math.floor(l.created / 1000),
    done_at: l.done ? Math.floor(l.done / 1000) : null,
    deleted,
    state: l.state === "waiting" ? "waiting" : null,
    note: l.note?.trim() || null,
  });
  return true;
}

/**
 * Laptop task ids are plain numbers, so a transfer only applies to the database it came from (optimistic id check).
 * No ID on either side (an older phone, a read-only file): as before, nothing is blocked.
 */
async function isForeign(copy: PhoneCopy): Promise<boolean> {
  if (!copy.dbId) return false;
  const mine = await api.databaseId().catch(() => null);
  return !!mine && mine !== copy.dbId;
}

/** What the phone sent that already exists here: imported lines and changed laptop tasks, for the two-way check. */
function syncItems(batch: PhoneBatch, seen: Set<string>, pcSeen: Record<string, number> = {}): PhoneSyncItem[] {
  const items: PhoneSyncItem[] = [];
  for (const l of batch.lines) {
    if (!seen.has(l.id) || !l.state) continue;
    items.push({
      key: `l:${l.id}`,
      pc_seen: pcSeen[`l:${l.id}`],
      phone_id: l.id,
      base: 0,
      at: Math.floor((l.at ?? 0) / 1000),
      phone: { text: lineText(l.text), state: l.state, important: false, snooze: null, note: l.note ?? "" },
    });
  }
  for (const t of batch.tasks ?? []) {
    items.push({
      key: `e:${t.id}`,
      pc_seen: pcSeen[`e:${t.id}`],
      entry_id: t.id,
      base: t.base,
      at: Math.floor(t.at / 1000),
      phone: { text: t.text, state: t.state, important: t.important, snooze: t.snooze, note: t.note },
    });
  }
  return items;
}

/** Lines where the phone saw the PC version and chose its own as the newer one: decided for the phone, while the task is still that version. */
function phoneWins(wins: [string, number][] = [], decisions: Record<string, string> = {}, pcSeen: Record<string, number> = {}) {
  return {
    decisions: { ...Object.fromEntries(wins.map(([id]) => [`l:${id}`, "phone"])), ...decisions },
    pcSeen: { ...Object.fromEntries(wins.map(([id, at]) => [`l:${id}`, at])), ...pcSeen },
  };
}

const uniqueLines = (lines: PhoneLine[]) => lines.filter((l, i) => lines.findIndex((x) => x.id === l.id) === i);

/** Step 1: nothing is written. Returns the tasks that changed on both sides and differ: the user decides these first. */
export async function planPhoneBatch(batch: PhoneBatch): Promise<PhoneConflict[]> {
  const seen = new Set(await api.phoneSeen(uniqueLines(batch.lines).map((l) => l.id)));
  const w = phoneWins(batch.wins);
  const items = syncItems((await isForeign(batch)) ? { ...batch, tasks: [] } : batch, seen, w.pcSeen);
  if (items.length === 0) return [];
  return (await api.phoneSync(items, w.decisions, true)).conflicts;
}

/**
 * Step 2: import the new lines and sync the rest. `decisions` maps a conflict key to phone, pc or skip.
 * `done` and `changes` are the older payload kinds (v3 to v5).
 * `pcSeen` maps a conflict key to the laptop change time the user saw in Decide: a decision for the phone only holds while the laptop task is still that version.
 */
export async function importPhoneLines(
  lines: PhoneLine[],
  done: number[] = [],
  changes: PhoneChange[] = [],
  tasks: PhoneTask[] = [],
  decisions: Record<string, string> = {},
  copy: PhoneCopy = {},
  pcSeen: Record<string, number> = {},
): Promise<ImportResult> {
  // A transfer from another database: its new lines still import, its laptop-task rows are skipped.
  const foreign = await isForeign(copy);
  if (foreign) {
    tasks = [];
    done = [];
    changes = [];
  }
  // Checked before the import, so tags and people the import itself creates do not count.
  let stale = false;
  try {
    stale = foreign ? true : await api.phoneStale(copy.stamp ?? null, copy.held ?? []);
  } catch {
    stale = false;
  }
  const unique = uniqueLines(lines);
  const seen = new Set(await api.phoneSeen(unique.map((l) => l.id)));
  const result: ImportResult = { titles: [], imported: 0, importedDone: 0, already: 0, failed: 0, done: 0, changed: 0, kept: 0, skipped: 0, stale: false, foreign };
  for (const l of unique) {
    if (seen.has(l.id)) {
      if (l.state) continue; // payload v6: the two-way check below handles it
      // Older payload: imported before. If it was ticked off since, the imported entry is closed now.
      if (l.done && (await api.phoneCloseSeen(l.id, Math.floor(l.done / 1000)))) result.done += 1;
      else result.already += 1;
      continue;
    }
    try {
      if (await importLine(l)) {
        result.imported += 1;
        result.titles.push(lineText(l.text));
        if (l.done) result.importedDone += 1;
      }
    } catch {
      result.failed += 1;
    }
  }
  const w = phoneWins(copy.wins, decisions, pcSeen);
  const items = syncItems({ lines: unique, tasks }, seen, w.pcSeen);
  if (items.length > 0) {
    const o = await api.phoneSync(items, w.decisions, false);
    result.already += o.same;
    result.changed += o.applied;
    result.kept += o.kept_pc;
    result.skipped += o.skipped + o.conflicts.length;
  }
  if (done.length > 0) result.done = await api.phoneDone(done);
  if (changes.length > 0) result.changed += await api.phoneApply(changes);
  // Keep PC leaves the phone with its old values: it must get the laptop's version again.
  result.stale = stale || result.kept > 0;
  return result;
}
