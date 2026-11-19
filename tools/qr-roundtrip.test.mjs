// The phone draws the codes, the laptop reads them with jsQR: prove the two fit together.
import test from "node:test";
import assert from "node:assert/strict";
import jsQR from "../ui/node_modules/jsqr/dist/jsQR.js";
import qrcode from "../phone/qr.js";
import { encodeBatch, FrameCollector } from "../phone/frames.js";

function picture(text, scale = 6, quiet = 4) {
  const q = qrcode(0, "M");
  q.addData(text, "Byte");
  q.make();
  const n = q.getModuleCount();
  const size = (n + quiet * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.floor(y / scale) - quiet;
      const c = Math.floor(x / scale) - quiet;
      if (r >= 0 && c >= 0 && r < n && c < n && q.isDark(r, c)) {
        const i = (y * size + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = 0;
      }
    }
  }
  return { data, size };
}

test("codes drawn by the phone page are read by jsQR and import round-trips", async () => {
  const lines = Array.from({ length: 30 }, (_, i) => ({
    id: Math.random().toString(36).slice(2, 10).padEnd(8, "0"),
    text: `#proj${i % 3} order ${i} +Frank due later`,
    created: 1_700_000_000_000 + i * 61_000,
  }));
  const { frames } = await encodeBatch(lines);
  const collector = new FrameCollector();
  let last;
  for (const f of frames) {
    const { data, size } = picture(f);
    const code = jsQR(data, size, size);
    assert.ok(code, "jsQR found a code");
    assert.equal(code.data, f);
    last = await collector.add(code.data);
  }
  assert.equal(last.status, "done");
  assert.equal(last.lines.length, 30);
  assert.equal(last.lines[7].text, lines[7].text);
});
