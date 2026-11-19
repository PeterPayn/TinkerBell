// Pocket Spark transfer format (docs/phone-capture.md). Pure functions, no
// DOM: the phone page and the tests use this file, and the laptop decoder (P3)
// follows the same spec.
//
// Frame text:  TB1:<batch>:<n>/<count>:<data>
//   batch  first 8 chars of base64url(SHA-256 of the compressed payload)
//   n      1-based frame number, count = number of frames
//   data   a slice of base64url(deflate-raw(payload))
// Payload text: "v1" line (plain; "v2" is reserved for encryption, parked), then one line per entry: id TAB seconds(base36) TAB text.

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

/** lines: [{ id, text, created (epoch ms) }] -> { batch, frames: string[] } */
export async function encodeBatch(lines, dataChars = FRAME_DATA_CHARS) {
  const rows = lines.map((l) => `${l.id}\t${Math.floor(l.created / 1000).toString(36)}\t${clean(l.text)}`);
  const payload = new TextEncoder().encode(["v1", ...rows].join("\n"));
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
  constructor() {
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
      const lines = await this.#decode();
      const done = { status: "done", got: this.got, count: this.count, batch: this.batch, lines };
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
    if (head !== "v1") throw new Error("version");
    return rows.map((row) => {
      const a = row.indexOf("\t");
      const b = row.indexOf("\t", a + 1);
      return { id: row.slice(0, a), created: parseInt(row.slice(a + 1, b), 36) * 1000, text: row.slice(b + 1) };
    });
  }
}
