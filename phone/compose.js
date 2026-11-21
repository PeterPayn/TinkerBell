// Pocket Spark entry sheet: the pure parts (no DOM), so they can be tested.
// Run the tests: node --test tools/compose.test.mjs

const low = (s) => String(s).toLowerCase();
const SMART = new Set(["important", "private", "inbox"]);

/** A name that can be typed as one word after # or +. */
export const usable = (n) => typeof n === "string" && /^[^\s#+]+$/.test(n);

/** Tags typed as plain topics have no smart or due meaning. */
export const isTopic = (n) => usable(n) && !n.includes(":") && !SMART.has(low(n));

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

/**
 * Which names fill the visible slots. Selected ones always show (up to n), then the ones used
 * lately, then the pool in its own order. `hidden` counts selected names that did not fit.
 */
export function pickSlots({ pool, selected, recent, n }) {
  const seen = new Set();
  const slots = [];
  const take = (name) => {
    const k = low(name);
    if (seen.has(k) || slots.length >= n) return;
    seen.add(k);
    slots.push(canon(name, pool));
  };
  for (const s of selected) take(s);
  const chosen = new Set(slots.map(low));
  for (const r of recent) take(r);
  for (const p of pool) take(p);
  const shown = selected.filter((s) => chosen.has(low(s))).length;
  return { slots, hidden: selected.length - shown };
}

/**
 * A name picked from the "All" list must be visible. It takes the last slot that is not selected;
 * the other slots keep their place. When every slot is selected, nothing moves.
 */
export function swapIn(slots, name, selected, n) {
  if (slots.some((s) => low(s) === low(name))) return slots;
  if (slots.length < n) return [...slots, name];
  const sel = new Set(selected.map(low));
  for (let i = slots.length - 1; i >= 0; i--) {
    if (!sel.has(low(slots[i]))) {
      const next = slots.slice();
      next[i] = name;
      return next;
    }
  }
  return slots;
}

const pad = (v) => String(v).padStart(2, "0");

/** The due word for a chip, or "" when it is not a valid choice. A date must be a real YYYY-MM-DD. */
export function dueWord(choice) {
  if (choice === "today" || choice === "tomorrow" || choice === "mon") return choice;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(choice));
  if (!m) return "";
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(y, mo - 1, d);
  const ok = dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
  return ok ? `${y}-${pad(mo)}-${pad(d)}` : "";
}

/** The line as it is saved: the typed text plus the tags, people and due word the sheet has on. */
export function withTokens(text, { tags = [], persons = [], due = "" } = {}) {
  const t = String(text).trim();
  const hasTag = new Set(namesIn(t, "#").map(low));
  const hasPerson = new Set(namesIn(t, "+").map(low));
  const add = [];
  for (const n of tags) if (isTopic(n) && !hasTag.has(low(n))) add.push("#" + n);
  for (const n of persons) if (usable(n) && !hasPerson.has(low(n))) add.push("+" + n);
  const word = dueWord(due);
  if (word && !/(^|\s)#due:/i.test(t)) add.push("#due:" + word);
  return add.length ? `${t} ${add.join(" ")}` : t;
}
