// Pocket Spark transfer format (docs/phone-capture.md). Pure functions, no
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
//   L1  laptop -> phone: rows "T TAB name TAB color" (tag), "P TAB name TAB color" (person),
//       "E TAB id TAB due(seconds, base36, or empty) TAB text" (an entry tagged ToPhone).
//   v2  reserved for encryption (parked, not built). A decoder rejects every head it does not know.

export const FRAME_DATA_CHARS = 320;
const PREFIX = "TB1";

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
 * done: laptop entry ids ticked off on the phone.
 */
export async function encodeBatch(lines, dataChars = FRAME_DATA_CHARS, done = []) {
  const v4 = lines.some((l) => l.done);
  const secs = (ms) => Math.floor(ms / 1000).toString(36);
  const rows = lines.map((l) =>
    v4
      ? `${l.id}\t${secs(l.created)}\t${l.done ? secs(l.done) : ""}\t${clean(l.text)}`
      : `${l.id}\t${secs(l.created)}\t${clean(l.text)}`,
  );
  const marks = done.map((id) => `D\t${id}`);
  const head = v4 ? "v4" : done.length ? "v3" : "v1";
  return encodePayload([head, ...rows, ...marks], dataChars);
}

/** Laptop -> phone. outbox: { tags: [{name, color}], persons: [{name, color}], entries: [{id, text, due (epoch s) or null}] } */
export async function encodeOutbox(outbox, dataChars = FRAME_DATA_CHARS) {
  const rows = [
    ...outbox.tags.map((t) => `T\t${clean(t.name)}\t${t.color ?? ""}`),
    ...outbox.persons.map((p) => `P\t${clean(p.name)}\t${p.color ?? ""}`),
    ...outbox.entries.map((e) => `E\t${e.id}\t${e.due ? Math.floor(e.due).toString(36) : ""}\t${clean(e.text)}`),
  ];
  return encodePayload(["L1", ...rows], dataChars);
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
  /** heads: the payload kinds this collector accepts. The laptop reads phone batches, the phone reads "L1". */
  constructor(heads = ["v1", "v3", "v4"]) {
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
    } catch {
      this.reset();
      return { status: "error", got: 0, count: 0 };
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
    if (head === "L1") return { outbox: parseOutbox(rows) };
    const lines = [];
    const done = [];
    for (const row of rows) {
      if (head !== "v1" && row.startsWith("D\t")) {
        const id = Number(row.slice(2));
        if (Number.isInteger(id) && id > 0) done.push(id);
        continue;
      }
      const a = row.indexOf("\t");
      const b = row.indexOf("\t", a + 1);
      if (head === "v4") {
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
    return { lines, done };
  }
}

function parseOutbox(rows) {
  const out = { tags: [], persons: [], entries: [] };
  for (const row of rows) {
    const c = row.split("\t");
    if (c[0] === "T" && c[1]) out.tags.push({ name: c[1], color: c[2] || null });
    else if (c[0] === "P" && c[1]) out.persons.push({ name: c[1], color: c[2] || null });
    else if (c[0] === "E" && c[1] && c.length >= 4) {
      out.entries.push({ id: Number(c[1]), due: c[2] ? parseInt(c[2], 36) : null, text: c.slice(3).join(" ") });
    }
  }
  return out;
}
