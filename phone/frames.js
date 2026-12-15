// TinkerBell Pocket transfer format (docs/phone-capture.md). Pure functions, no
// DOM: the phone page and the tests use this file, and the laptop decoder (P3)
// follows the same spec.
//
// Frame text:  TB1:<batch>:<n>/<count>:<data>
//   batch  first 8 chars of base64url(SHA-256 of the compressed payload)
//   n      1-based frame number, count = number of frames
//   data   a slice of base64url(deflate-raw(payload))
// Payload text, first line says what it is:
//   v1  phone -> laptop: one row per line: id TAB seconds(base36) TAB text.
//   v3  phone -> laptop: like v1, plus rows "D TAB <laptop entry id>" for entries ticked off on the phone.
//   v4  phone -> laptop: like v3, but a line row has a fourth column: id TAB seconds TAB done-seconds(base36, empty = open) TAB text.
//       Sent only when a phone-made line is ticked off, so the common batch still reads as v1 or v3 on an older laptop.
//   v5  phone -> laptop: like v4 (line rows always have the four columns), plus rows
//       "M TAB laptop entry id TAB field TAB value": field status (waiting | open | dropped), important (1 | 0),
//       snooze (seconds, base36, empty = no snooze), text (the new task line). Sent only when the phone changed a laptop entry that way.
//   v6  phone -> laptop (two-way sync): every task carries its change time, so each side knows who changed it last.
//       "N TAB id TAB created TAB state TAB at TAB note TAB text"  a line made on the phone (state open | done | dropped,
//           at = when the phone last changed it, seconds base36, note with \\ \n \t escapes).
//       "E TAB laptop entry id TAB base TAB at TAB state TAB important(1|0) TAB snooze(base36 or empty) TAB note TAB text"
//           a laptop task the phone changed (state open | waiting | done | dropped; base = the entry's change time when the
//           phone last agreed with the laptop, seconds base36).
//   L1  laptop -> phone: rows "T TAB name TAB color" (tag), "P TAB name TAB color" (person),
//       "E TAB id TAB due(seconds, base36, or empty) TAB text" (an entry tagged ToPhone).
//       Since the hidden-names change a T or P row may carry a fourth column "h": the name is hidden on the laptop.
//       Older decoders ignore the extra column.
//   L2  laptop -> phone: like L1, but an entry row is "E TAB id TAB due TAB flags TAB snooze TAB text":
//       flags = letters (w waiting, i important), snooze = seconds base36 or empty.
//   L3  laptop -> phone: like L2, but an entry row is "E TAB id TAB due TAB flags TAB snooze TAB modified TAB note TAB text":
//       modified = the entry's change time (seconds base36), note = its description (escaped like v6).
//       L3 may also carry rows "F TAB phone line id TAB modified TAB state TAB note TAB text": a phone-made line the laptop
//       changed since the last agreement (state open | waiting | done | dropped, modified = seconds base36, text without
//       tags). Older phones skip the row.
//   Row "W TAB phone line id TAB modified" (phone -> laptop in v6): the phone saw the laptop's version of that line (change
//       time, seconds base36) and kept its own, as the newer one. The laptop applies it without asking while the task
//       is still that version. Older laptops skip the row.
//   Row "B TAB database id" (phone -> laptop in v6, laptop -> phone in L1..L3): the laptop database the held tasks
//       belong to. The laptop applies task rows only when it matches its own. Older decoders skip unknown rows.
//   v7  both ways (PF3): the sync engine's message as JSON, one row after the head (docs/phone-capture.md, Sync engine).
//       Both sides send it only to a device that announced it speaks v7. The announcement is a row in v6 and L3:
//   Row "Y TAB 7 TAB device id TAB device name" (v6 and L3): "I speak v7; this is my device id". Older decoders skip it.
//   v2  reserved for encryption (parked, not built). A decoder rejects every head it does not know.

export const FRAME_DATA_CHARS = 320;
/** The newest message format this file reads and writes (the "Y" row says so). */
export const SYNC_FORMAT = 7;
const DEVICE_ID = /^[0-9a-f]{16,64}$/;
const PREFIX = "TB1";
// A laptop database ID (UUID v4).
const DB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function toB64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64(text) {
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function through(bytes, stream) {
  const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

async function batchId(bytes) {
  return toB64(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).slice(0, 8);
}

const clean = (text) => text.replace(/[\t\r\n]+/g, " ").trim();
// A note may have several lines: backslash, newline and tab are escaped so a row stays one row.
const esc = (t) => (t ?? "").replace(/\r/g, "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\t/g, "\\t");
const unesc = (t) => t.replace(/\\(\\|n|t)/g, (_, c) => (c === "n" ? "\n" : c === "t" ? "\t" : "\\"));
const b36 = (ms) => Math.floor(ms / 1000).toString(36);
const fromB36 = (t) => (t ? parseInt(t, 36) : 0);

async function encodePayload(rows, dataChars) {
  const payload = new TextEncoder().encode(rows.join("\n"));
  const packed = await through(payload, new CompressionStream("deflate-raw"));
  const batch = await batchId(packed);
  const data = toB64(packed);
  const count = Math.max(1, Math.ceil(data.length / dataChars));
  const frames = [];
  for (let n = 1; n <= count; n++) {
    frames.push(`${PREFIX}:${batch}:${n}/${count}:${data.slice((n - 1) * dataChars, n * dataChars)}`);
  }
  return { batch, frames };
}

/**
 * Phone -> laptop. lines: [{ id, text, created (epoch ms), done (epoch ms when ticked off, else null/absent) }],
 * done: laptop entry ids ticked off on the phone,
 * changes: [{ id, field: "status" | "important" | "snooze" | "text", value }] (snooze value in epoch seconds, "" clears).
 */
export async function encodeBatch(lines, dataChars = FRAME_DATA_CHARS, done = [], changes = []) {
  const v5 = changes.length > 0;
  const v4 = v5 || lines.some((l) => l.done);
  const secs = (ms) => Math.floor(ms / 1000).toString(36);
  const rows = lines.map((l) =>
    v4
      ? `${l.id}\t${secs(l.created)}\t${l.done ? secs(l.done) : ""}\t${clean(l.text)}`
      : `${l.id}\t${secs(l.created)}\t${clean(l.text)}`,
  );
  const marks = done.map((id) => `D\t${id}`);
  const edits = changes.map((c) => `M\t${c.id}\t${c.field}\t${c.field === "snooze" && c.value !== "" ? Number(c.value).toString(36) : c.field === "text" ? clean(c.value) : c.value}`);
  const head = v5 ? "v5" : v4 ? "v4" : done.length ? "v3" : "v1";
  return encodePayload([head, ...rows, ...marks, ...edits], dataChars);
}

/**
 * Phone -> laptop, two-way sync (v6).
 * lines: [{ id, text, created (epoch ms), state: "open" | "done" | "dropped", at (epoch ms), note }]
 * tasks: [{ id (laptop entry id), base (epoch s), at (epoch ms), state, important, snooze (epoch s or null), note, text }]
 * copy: optional { stamp, held: [{ id, mod (epoch s) }] }, see below.
 * known: optional { exe, app }: the newest PC version this phone app knows of and its own version.
 *   Row "X TAB exe TAB app"; older laptops skip unknown rows.
 */
export async function encodeSync(lines, tasks, dataChars = FRAME_DATA_CHARS, copy = null, known = null, me = null) {
  const rows = [
    ...yRow(me),
    ...(known?.exe ? [`X\t${known.exe}\t${known.app || ""}`] : []),
    // What the phone holds of the laptop's data, so the laptop can tell when the phone is out of date:
    // "S TAB stamp" (the list stamp from the last Get from PC) and "K TAB id TAB modified" per laptop entry held.
    // "B TAB database id": which laptop database the held tasks came from. Old decoders skip unknown rows.
    ...(copy?.dbId ? [`B\t${copy.dbId}`] : []),
    ...(copy?.wins || []).map((w) => `W\t${w.id}\t${Math.floor(w.seen || 0).toString(36)}`),
    ...(copy?.stamp ? [`S\t${copy.stamp}`, ...(copy.held || []).map((h) => `K\t${h.id}\t${Math.floor(h.mod || 0).toString(36)}`)] : []),
    ...lines.map((l) => `N\t${l.id}\t${b36(l.created)}\t${l.state}\t${b36(l.at)}\t${esc(l.note)}\t${clean(l.text)}`),
    ...tasks.map(
      (t) => `E\t${t.id}\t${Math.floor(t.base || 0).toString(36)}\t${b36(t.at)}\t${t.state}\t${t.important ? 1 : 0}\t${t.snooze ? Math.floor(t.snooze).toString(36) : ""}\t${esc(t.note)}\t${clean(t.text)}`,
    ),
  ];
  return encodePayload(["v6", ...rows], dataChars);
}

const yRow = (me) => (me?.id ? [`Y\t${SYNC_FORMAT}\t${me.id}\t${clean(me.name || "")}`] : []);

/** Both ways (v7): the sync engine's message. One JSON row; frames carry it like any other payload. */
export async function encodeMessage(message, dataChars = FRAME_DATA_CHARS) {
  return encodePayload(["v7", JSON.stringify(message)], dataChars);
}

/** Laptop -> phone. outbox: { tags, persons, entries: [{id, text, due (epoch s) or null, waiting, important, snooze (epoch s) or null}] } */
export async function encodeOutbox(outbox, dataChars = FRAME_DATA_CHARS) {
  const rows = [
    ...yRow(outbox.me),
    ...(outbox.pc ? [`V\t${outbox.pc}`] : []), // the PC's own version; older phones skip unknown rows
    ...(outbox.dbId ? [`B\t${outbox.dbId}`] : []),
    ...(outbox.stamp ? [`S\t${outbox.stamp}`] : []),
    ...outbox.tags.map((t) => `T\t${clean(t.name)}\t${t.color ?? ""}${t.hidden ? "\th" : ""}`),
    ...outbox.persons.map((p) => `P\t${clean(p.name)}\t${p.color ?? ""}${p.hidden ? "\th" : ""}`),
    ...(outbox.lines || []).map((l) => `F\t${l.phone_id}\t${Math.floor(l.modified || 0).toString(36)}\t${l.state}\t${esc(l.note)}\t${clean(l.text)}`),
    ...outbox.entries.map((e) => {
      const flags = (e.waiting ? "w" : "") + (e.important ? "i" : "");
      const snooze = e.snooze ? Math.floor(e.snooze).toString(36) : "";
      const mod = Math.floor(e.modified || 0).toString(36);
      return `E\t${e.id}\t${e.due ? Math.floor(e.due).toString(36) : ""}\t${flags}\t${snooze}\t${mod}\t${esc(e.note)}\t${clean(e.text)}`;
    }),
  ];
  return encodePayload(["L3", ...rows], dataChars);
}

export function parseFrame(text) {
  const m = /^TB1:([A-Za-z0-9_-]{8}):(\d{1,3})\/(\d{1,3}):([A-Za-z0-9_-]+)$/.exec(text.trim());
  if (!m) return null;
  const n = Number(m[2]);
  const count = Number(m[3]);
  if (n < 1 || n > count) return null;
  return { batch: m[1], n, count, data: m[4] };
}

/** Collects frames in any order. add() resolves to a status object. */
export class FrameCollector {
  /** heads: the payload kinds this collector accepts. The laptop reads phone batches, the phone reads "L1", "L2" and "L3". */
  constructor(heads = ["v1", "v3", "v4", "v5", "v6", "v7"]) {
    this.heads = heads;
    this.reset();
  }

  reset() {
    this.batch = null;
    this.count = 0;
    this.parts = new Map();
  }

  get got() {
    return this.parts.size;
  }

  async add(text) {
    const f = parseFrame(text);
    if (!f) return { status: "ignored", got: this.got, count: this.count };
    if (f.batch !== this.batch || f.count !== this.count) {
      this.reset();
      this.batch = f.batch;
      this.count = f.count;
    }
    this.parts.set(f.n, f.data);
    if (this.got < this.count) return { status: "progress", got: this.got, count: this.count };
    try {
      const body = await this.#decode();
      const done = { status: "done", got: this.got, count: this.count, batch: this.batch, ...body };
      this.reset();
      return done;
    } catch (e) {
      this.reset();
      // "version": a well-formed code in a format this side does not know (the other side is newer or older).
      return { status: "error", got: 0, count: 0, reason: e instanceof Error && e.message === "version" ? "version" : "damaged" };
    }
  }

  async #decode() {
    let data = "";
    for (let n = 1; n <= this.count; n++) data += this.parts.get(n);
    const packed = fromB64(data);
    if ((await batchId(packed)) !== this.batch) throw new Error("checksum");
    const text = new TextDecoder().decode(await through(packed, new DecompressionStream("deflate-raw")));
    const [head, ...rows] = text.split("\n");
    if (!this.heads.includes(head)) throw new Error("version");
    if (head === "L1" || head === "L2" || head === "L3") return { outbox: parseOutbox(rows, head) };
    if (head === "v7") return { sync: JSON.parse(rows.join("\n")) };
    if (head === "v6") return parseSync(rows);
    const lines = [];
    const done = [];
    const changes = [];
    for (const row of rows) {
      if (head !== "v1" && row.startsWith("D\t")) {
        const id = Number(row.slice(2));
        if (Number.isInteger(id) && id > 0) done.push(id);
        continue;
      }
      if (head === "v5" && row.startsWith("M\t")) {
        const [, idText, field, value = ""] = row.split("\t");
        const id = Number(idText);
        if (!Number.isInteger(id) || id <= 0) continue;
        if (field === "status" && (value === "waiting" || value === "open" || value === "dropped")) changes.push({ id, field, value });
        else if (field === "text" && value.trim()) changes.push({ id, field, value: value.trim() });
        else if (field === "important" && (value === "1" || value === "0")) changes.push({ id, field, value });
        else if (field === "snooze") {
          const t = value === "" ? null : parseInt(value, 36);
          if (t === null || t > 0) changes.push({ id, field, value: t === null ? "" : String(t) });
        }
        continue;
      }
      const a = row.indexOf("\t");
      const b = row.indexOf("\t", a + 1);
      if (head === "v4" || head === "v5") {
        const c = row.indexOf("\t", b + 1);
        const doneAt = row.slice(b + 1, c);
        lines.push({
          id: row.slice(0, a),
          created: parseInt(row.slice(a + 1, b), 36) * 1000,
          done: doneAt ? parseInt(doneAt, 36) * 1000 : null,
          text: row.slice(c + 1),
        });
        continue;
      }
      lines.push({ id: row.slice(0, a), created: parseInt(row.slice(a + 1, b), 36) * 1000, text: row.slice(b + 1) });
    }
    return { lines, done, changes };
  }
}

function parseSync(rows) {
  const lines = [];
  const tasks = [];
  let stamp = null;
  let dbId = null;
  const held = [];
  const wins = [];
  let exe = null;
  let app = "";
  const states = ["open", "waiting", "done", "dropped"];
  let peer = null;
  for (const row of rows) {
    const c = row.split("\t");
    if (c[0] === "Y" && Number(c[1]) >= 7 && DEVICE_ID.test(c[2] || "")) peer = { id: c[2], name: c.slice(3).join(" ") };
    else if (c[0] === "S" && /^[0-9a-f]{10}$/.test(c[1] || "")) stamp = c[1];
    else if (c[0] === "B" && DB_ID.test(c[1] || "")) dbId = c[1];
    else if (c[0] === "W" && /^[\w-]+$/.test(c[1] || "") && c[2]) wins.push([c[1], fromB36(c[2])]);
    else if (c[0] === "K" && Number(c[1]) > 0) held.push([Number(c[1]), fromB36(c[2])]);
    else if (c[0] === "X" && /^\d+(\.\d+)*$/.test(c[1] || "")) { exe = c[1]; app = c[2] || ""; }
    else if (c[0] === "N" && c.length >= 7 && c[1] && states.includes(c[3])) {
      lines.push({
        id: c[1],
        created: fromB36(c[2]) * 1000,
        state: c[3],
        at: fromB36(c[4]) * 1000,
        note: unesc(c[5]),
        text: c.slice(6).join(" "),
        // The old shape, so code that reads `done` keeps working.
        done: c[3] === "done" ? fromB36(c[4]) * 1000 : null,
      });
    } else if (c[0] === "E" && c.length >= 9 && Number(c[1]) > 0 && states.includes(c[4])) {
      tasks.push({
        id: Number(c[1]),
        base: fromB36(c[2]),
        at: fromB36(c[3]) * 1000,
        state: c[4],
        important: c[5] === "1",
        snooze: c[6] ? fromB36(c[6]) : null,
        note: unesc(c[7]),
        text: c.slice(8).join(" "),
      });
    }
  }
  return { lines, tasks, done: [], changes: [], stamp, dbId, held, wins, exe, app, peer };
}

function parseOutbox(rows, head) {
  const out = { tags: [], persons: [], entries: [], lines: [], stamp: null, dbId: null, pc: null, peer: null };
  for (const row of rows) {
    const c = row.split("\t");
    if (c[0] === "Y" && Number(c[1]) >= 7 && DEVICE_ID.test(c[2] || "")) out.peer = { id: c[2], name: c.slice(3).join(" ") };
    else if (c[0] === "S" && /^[0-9a-f]{10}$/.test(c[1] || "")) out.stamp = c[1];
    else if (c[0] === "B" && DB_ID.test(c[1] || "")) out.dbId = c[1];
    else if (c[0] === "V" && /^\d+(\.\d+)*$/.test(c[1] || "")) out.pc = c[1];
    else if (c[0] === "T" && c[1]) out.tags.push({ name: c[1], color: c[2] || null, ...(c[3] === "h" ? { hidden: true } : {}) });
    else if (c[0] === "P" && c[1]) out.persons.push({ name: c[1], color: c[2] || null, ...(c[3] === "h" ? { hidden: true } : {}) });
    else if (c[0] === "F" && head === "L3" && /^[\w-]+$/.test(c[1] || "") && ["open", "waiting", "done", "dropped"].includes(c[3]) && c.length >= 6) {
      out.lines.push({ id: c[1], modified: fromB36(c[2]), state: c[3], note: unesc(c[4]), text: c.slice(5).join(" ") });
    } else if (c[0] === "E" && c[1] && head === "L3" && c.length >= 8) {
      const flags = c[3];
      out.entries.push({
        id: Number(c[1]),
        due: c[2] ? parseInt(c[2], 36) : null,
        waiting: flags.includes("w"),
        important: flags.includes("i"),
        snooze: c[4] ? parseInt(c[4], 36) : null,
        modified: fromB36(c[5]),
        note: unesc(c[6]),
        text: c.slice(7).join(" "),
      });
    } else if (c[0] === "E" && c[1] && head === "L2" && c.length >= 6) {
      const flags = c[3];
      out.entries.push({
        id: Number(c[1]),
        due: c[2] ? parseInt(c[2], 36) : null,
        waiting: flags.includes("w"),
        important: flags.includes("i"),
        snooze: c[4] ? parseInt(c[4], 36) : null,
        modified: 0,
        note: "",
        text: c.slice(5).join(" "),
      });
    } else if (c[0] === "E" && c[1] && head === "L1" && c.length >= 4) {
      out.entries.push({ id: Number(c[1]), due: c[2] ? parseInt(c[2], 36) : null, waiting: false, important: false, snooze: null, modified: 0, note: "", text: c.slice(3).join(" ") });
    }
  }
  return out;
}
