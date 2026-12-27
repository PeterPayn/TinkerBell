// #tag and +person pills.
import { fallbackColor } from "../compose.js";
import { infoOf } from "../lists.js";
import { filter } from "./items.js";
import { state } from "./store.js";

// ---- #tag and +person words shown as coloured pills, in the colour the PC sent (same look as TinkerBell: tags filled, people outlined)
export function nameColor(mark, name) {
  const key = name.toLowerCase();
  const mine = infoOf(state, mark === "#" ? "tags" : "persons", name).color;
  if (mine) return mine;
  const hit = (mark === "#" ? state.laptop.tags : state.laptop.persons).find((n) => String(n.name ?? n).toLowerCase() === key);
  return hit?.color || fallbackColor(name);
}
// `bang`: Important shows as the big "!" in front of the text (as in TinkerBell), so its #important word is left out.
export function richText(text, bang = false, scoped = false) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(/(^|\s)([#+])([^\s#+]+)/g)) {
    const start = m.index + m[1].length;
    if (start > last) out.push(text.slice(last, start));
    const [word, mark, name] = [m[2] + m[3], m[2], m[3]];
    if (bang && mark === "#" && /^important$/i.test(name)) {
      last = start + word.length;
      continue;
    }
    // In a tag or person view, that tag or person is not repeated on every row.
    if (scoped && ((mark === "#" && name.toLowerCase() === filter.tag) || (mark === "+" && name.toLowerCase() === filter.person))) {
      last = start + word.length;
      continue;
    }
    const span = document.createElement("span");
    span.textContent = mark === "#" && /^(due:|important$|private$)/i.test(name) ? word : name; // chips show names, not # and +
    const special = mark === "#" && /^(due:|important$|private$)/i.test(name);
    span.className = "tok" + (mark === "+" ? " person" : "") + (special ? " meta" : "");
    const color = special ? null : nameColor(mark, name);
    if (color) span.style.setProperty("--c", color);
    out.push(span);
    last = start + word.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
