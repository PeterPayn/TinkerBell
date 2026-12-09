// TinkerBell Pocket entry sheet: the pure parts (no DOM), so they can be tested.
// Run the tests: node --test tools/compose.test.mjs

const low = (s) => String(s).toLowerCase();

/**
 * System words (#44, #45): typed as a tag they switch a system tag, never make a topic.
 * One list for Pocket and the PC UI (spark.ts imports it); the core has the same list
 * (`crates/tinkerbell-core/src/system.rs`), all checked against `tools/system-words.json`.
 * Returns "important", "private", "review", "due", "every" or null. `inbox` is the old name of review.
 */
export function systemWord(name) {
  const n = low(name).trim().replace(/^#+/, "");
  if (n === "important" || n === "private") return n;
  if (n === "review" || n === "inbox") return "review";
  if (n.startsWith("due:")) return "due";
  if (n.startsWith("every:")) return "every";
  return null;
}

/** A name that can be typed as one word after # or +. */
export const usable = (n) => typeof n === "string" && /^[^\s#+]+$/.test(n);

/** Tags typed as plain topics have no smart or due meaning. */
export const isTopic = (n) => usable(n) && !n.includes(":") && !systemWord(n);

/** Names in a line after the mark (# or +), as typed, each once, smart and due words left out. */
export function namesIn(text, mark) {
  const out = [];
  const re = mark === "+" ? /(^|\s)\+([^\s#+]+)/g : /(^|\s)#([^\s#+]+)/g;
  for (const m of String(text).matchAll(re)) {
    const n = m[2];
    if (mark === "#" && !isTopic(n)) continue;
    if (!out.some((x) => low(x) === low(n))) out.push(n);
  }
  return out;
}

/** The stored casing of a name: the pool's spelling wins over what was typed. */
export const canon = (name, pool) => pool.find((p) => low(p) === low(name)) ?? name;

const pad = (v) => String(v).padStart(2, "0");

// ---- due words: the same grammar as the PC (smart.rs `parse_due`), worked out on the phone
const DAY = 86400000;
const toDays = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / DAY);
const fromDays = (n) => {
  const d = new Date(n * DAY);
  return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
};
const isoOf = (n) => {
  const [y, m, d] = fromDays(n);
  return `${String(y).padStart(4, "0")}-${pad(m)}-${pad(d)}`;
};
const weekdayOf = (n) => (((n + 4) % 7) + 7) % 7; // 0 = Sunday
const dayOfIso = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const n = toDays(+m[1], +m[2], +m[3]);
  return isoOf(n) === s ? n : null; // only real dates
};
const NAMES = [["sun", "sunday"], ["mon", "monday"], ["tue", "tuesday"], ["wed", "wednesday"], ["thu", "thursday"], ["fri", "friday"], ["sat", "saturday"]];
const weekdayNo = (w) => {
  const i = NAMES.findIndex(([a, b]) => w === a || w === b);
  return i < 0 ? null : i;
};
function addMonths(n, k) {
  const [y, m, d] = fromDays(n);
  const total = y * 12 + (m - 1) + k;
  const ny = Math.floor(total / 12);
  const nm = (((total % 12) + 12) % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return toDays(ny, nm, Math.min(d, last));
}
const nextWeekday = (now, target) => now + ((((target - weekdayOf(now) - 1) % 7) + 7) % 7) + 1; // never today
function parseSpan(spec, now) {
  const rest = spec.startsWith("in") ? spec.slice(2) : spec;
  const m = /^(\d+)(.*)$/.exec(rest);
  if (!m || m[1].length > 3) return null;
  const n = Number(m[1]);
  if (["d", "day", "days"].includes(m[2])) return now + n;
  if (["w", "wk", "week", "weeks"].includes(m[2])) return now + 7 * n;
  if (["m", "month", "months"].includes(m[2])) return addMonths(now, n);
  return null;
}

/**
 * The date a due word means, as "YYYY-MM-DD", or null. `today` is the local date.
 * today, tomorrow, a weekday (the next one, never today), nextfri, nextweek, 2d 3w 1m (also in2w, 2weeks), or a date.
 * Case, spaces, "-" and "_" are ignored.
 */
export function parseDue(spec, today) {
  const now = dayOfIso(today);
  if (now === null) return null;
  const raw = String(spec).trim().toLowerCase();
  const full = dayOfIso(raw);
  if (full !== null) return isoOf(full);
  const key = raw.replace(/[\s_-]/g, "");
  const mondayNext = now + 7 - ((weekdayOf(now) + 6) % 7);
  let days;
  if (key === "today") days = now;
  else if (key === "tomorrow") days = now + 1;
  else if (key === "nextweek") days = mondayNext;
  else if (weekdayNo(key) !== null) days = nextWeekday(now, weekdayNo(key));
  else if (key.startsWith("next") && weekdayNo(key.slice(4)) !== null) days = mondayNext + ((((weekdayNo(key.slice(4)) - 1) % 7) + 7) % 7);
  else {
    days = parseSpan(key, now);
    if (days === null) return null;
  }
  return isoOf(days);
}

/** Today's date on this phone, "YYYY-MM-DD". */
export function localToday(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A due chip's choice is valid when it means a date. */
export const dueWord = (choice) => (parseDue(choice, "2000-01-03") ? String(choice) : "");

/** The date of the `#due:` word in a line, or "". */
export function dueOfText(text, today) {
  const m = /(^|\s)#due:(\S+)/i.exec(String(text));
  return (m && parseDue(m[2], today)) || "";
}

/**
 * The line as it is saved: the typed text plus what the sheet has on. A typed or chosen due word is
 * saved as the date it means on the day of typing, so a line sent a day later still means the same day.
 */
export function withTokens(text, { tags = [], persons = [], due = "", important = false, isPrivate = false, today = localToday() } = {}) {
  let t = String(text).trim().replace(/(^|\s)#due:(\S+)/gi, (all, pre, spec) => {
    const iso = parseDue(spec, today);
    return iso ? `${pre}#due:${iso}` : all;
  });
  const hasTag = new Set(namesIn(t, "#").map(low));
  const hasPerson = new Set(namesIn(t, "+").map(low));
  const add = [];
  for (const n of tags) if (isTopic(n) && !hasTag.has(low(n))) add.push("#" + n);
  for (const n of persons) if (usable(n) && !hasPerson.has(low(n))) add.push("+" + n);
  if (important && !/(^|\s)#important(\s|$)/i.test(t)) add.push("#important");
  if (isPrivate && !/(^|\s)#private(\s|$)/i.test(t)) add.push("#private");
  const iso = due ? parseDue(due, today) : null;
  if (iso && !/(^|\s)#due:/i.test(t)) add.push("#due:" + iso);
  return add.length ? `${t} ${add.join(" ")}` : t;
}

// The same approved swatches as tinkerbell-core::palette. Synced colours win.
export const TAG_PALETTE = ["#62B8E8", "#B79CF2", "#80C896", "#FFC94D", "#E986B1", "#F2A66F", "#65D1C1", "#92A6FF"];
export function fallbackColor(name) {
  const key = String(name).toLowerCase();
  const named = { work: 0, spec: 1, home: 2, ideas: 3, "team-meeting": 4 };
  let hash = 0;
  for (const c of key) hash = (Math.imul(hash, 31) + c.codePointAt(0)) >>> 0;
  return TAG_PALETTE[named[key] ?? hash % TAG_PALETTE.length];
}

// Only completed words become selected chips; the final unfinished word stays editable.
export function completedNames(text, mark) {
  return namesIn(String(text).replace(/\S+$/, ""), mark);
}
export function selectedNames(sticky, typed) {
  const out = [...sticky];
  for (const n of typed) if (!out.some((x) => low(x) === low(n))) out.push(n);
  return out;
}

/** A short name of a task for feedback toasts: tags and people left out, cut at 32 characters, in curly quotes. */
export function taskName(text) {
  const flat = (t) => String(t).replace(/[\t\r\n]+/g, " ").trim();
  const t = flat(String(text).replace(/(^|\s)[#+][^\s#+]+/g, "$1")).replace(/\s+/g, " ") || flat(text);
  return `“${t.length > 32 ? t.slice(0, 31) + "…" : t}”`;
}

/** A task line without its #tag and +person words, as the PC stores it. */
export const bareText = (t) => String(t).replace(/(^|\s)[#+][^\s#+]+/g, "$1").replace(/\s+/g, " ").trim();

/** The PC's new task text, with the phone line's own tag and person words kept. */
export function retext(oldText, pcText) {
  const words = [...String(oldText).matchAll(/(^|\s)([#+][^\s#+]+)/g)].map((m) => m[2]);
  return [pcText, ...words].join(" ").trim();
}

/**
 * Phone-made lines the PC changed since the last agreement, against what the phone holds (last-write-wins).
 * pcLines: [{ id, text, state, note, modified (epoch s) }]. lines: the phone's lines. noteOf(l), stateOf(l): its note and state.
 * Returns the ones that really differ: { id, pc, conflict, newest }. conflict = the phone changed the line too
 * (or the PC never confirmed it); newest = "pc" or "phone", by change time, a tie goes to the PC.
 */
export function planBack(pcLines, lines, noteOf, stateOf) {
  const out = [];
  for (const p of pcLines) {
    const l = lines.find((x) => x.id === p.id);
    if (!l) continue;
    if (bareText(l.text) === p.text && stateOf(l) === p.state && noteOf(l) === p.note) continue;
    const at = l.at || l.created || 0;
    const conflict = l.synced === undefined || at > l.synced;
    out.push({ id: p.id, pc: p, conflict, newest: !conflict || p.modified * 1000 >= at ? "pc" : "phone" });
  }
  return out;
}
