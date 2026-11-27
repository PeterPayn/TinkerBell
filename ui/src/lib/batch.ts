// LLM batch (LB2): a pasted answer read into entries, with the chips of the batch screen on top.
// The text reader is shared with Pocket (phone/batch.js); each entry line is read like a Spark line.
import { api, type BatchEntry } from "./api";
import { readCaptureLine, resolveCaptureTokens, smartOf } from "./spark";
import { parseBatch, batchKey, unreadable, alignTags, type BatchItem, type BatchProblem } from "../../../phone/batch.js";
import { dayKey, fromInputDate } from "../../../phone/snooze.js";

export type Chips = {
  tagIds: number[];
  persons: { id: number; name: string }[];
  private: boolean;
  inbox: boolean;
  important: boolean;
  /** "YYYY-MM-DD" or "". An entry's own #due word wins. */
  due: string;
};

export type ReadPaste = { found: boolean; items: BatchItem[]; problems: BatchProblem[]; seen: number };

/** Read a paste without writing anything: the entries, the lines that failed, and how many are there already. */
export async function readPaste(text: string): Promise<ReadPaste> {
  const parsed = parseBatch(text);
  const items: BatchItem[] = [];
  const problems = [...parsed.problems];
  for (const item of parsed.items) {
    const { names } = readCaptureLine(item.line, []);
    let bad = "";
    for (const name of names) {
      const s = await smartOf(name);
      if (s?.smart === "due" && !s.date) bad = unreadable("due", name);
      else if (s?.smart === "every" && !s.rule) bad = unreadable("every", name);
    }
    if (bad) problems.push({ raw: `- ${item.line}`, reason: bad });
    else items.push(item);
  }
  const keys = items.map(batchKey);
  const seen = keys.length ? (await api.batchSeen(keys)).length : 0;
  return { found: parsed.found, items, problems, seen };
}

/** Make the batch: tags and people named in the paste are found or made now. */
export async function createFromPaste(items: BatchItem[], chips: Chips) {
  const today = dayKey(await api.now());
  const entries: BatchEntry[] = [];
  // Tags typed in the paste take the spelling of an existing tag (#RFI, #rfi, #project_x, #Project-X).
  const tagNames = (await api.listTags()).map((t) => t.name);
  for (const item of items) {
    const line = alignTags(item.line, tagNames);
    const { text, names, plus, off } = readCaptureLine(line, chips.persons.map((p) => p.name));
    const r = await resolveCaptureTokens({
      names, plus, off, tagIds: chips.tagIds, persons: chips.persons,
      private: chips.private, inbox: chips.inbox, important: chips.important, due: chips.due || null,
    });
    entries.push({
      key: batchKey(item),
      text,
      description: item.details.join("\n").trim(),
      tag_ids: r.tagIds,
      person_ids: r.personIds,
      private: r.asPrivate,
      inbox: r.asInbox,
      important: r.asImportant,
      follow_up_at: r.dueDate ? fromInputDate(r.dueDate) : null,
      repeat: r.repeat,
    });
  }
  return api.createBatch(entries, today);
}
