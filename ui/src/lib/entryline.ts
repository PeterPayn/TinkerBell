// Small text helpers for picking tags and people (RV3). Pure, no calls, so the node tests can load them.
import { systemWord } from "../../../phone/compose.js";

/** One suggestion in a typed field's dropdown (lib/Suggest.svelte). */
export type Option = {
  key: string;
  /** What the chip shows. */
  label: string;
  /** What Tab puts into the field, and what an exact typed match is compared with. */
  fill: string;
  color?: string | null;
  /** A system tag (Important, Private, Review, Due, Repeat): shown as a smart chip. */
  smart?: boolean;
  /** A look-alike of what was typed ("did you mean"), listed after the real matches. */
  near?: boolean;
};

const CHIP: Record<string, string> = { important: "Important", private: "Private", review: "Review", due: "Due", every: "Repeat" };

/** The chip a system word stands for ("Important", "Repeat", …), or null for a plain name. */
export function systemChip(name: string): string | null {
  const kind = systemWord(name);
  return kind ? CHIP[kind] : null;
}

/** The short line shown when a system word is typed as a tag name, or null when the name is fine. Same text as the core's error. */
export function reservedNote(name: string): string | null {
  const chip = systemChip(name);
  return chip ? `${name.trim().replace(/^#+/, "")} is a system tag. Use the ${chip} chip.` : null;
}

/** System words the typed text stands for or starts: "imp" offers "important", "due:fri" itself. Best first. */
export function systemChoices(typed: string): string[] {
  const q = typed.trim().replace(/^#+/, "").toLowerCase();
  if (!q) return [];
  if (systemWord(q)) return [q];
  if (q.length < 2) return [];
  const out: string[] = [];
  for (const [word, as] of [["important", "important"], ["private", "private"], ["review", "review"], ["inbox", "review"]]) {
    if (word.startsWith(q) && !out.includes(as)) out.push(as);
  }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The line without one `#name` (tag) or `+name` / `+"two words"` (person) token, any case. */
export function dropToken(line: string, sign: "#" | "+", name: string): string {
  const n = escape(name);
  const word = sign === "#" ? `#${n}` : `\\+(?:"${n}"|${n})`;
  return line
    .replace(new RegExp(`(?<=^|\\s)${word}(?=\\s|$|[,.;:!?)])`, "giu"), "")
    .replace(/\s{2,}/g, " ")
    .trim();
}
