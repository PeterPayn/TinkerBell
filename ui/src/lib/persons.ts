// Person tokens in the capture line. Pure text work, no calls.
//   +Name or +"Two Words"  adds a person to this one entry (the name stays in the text)
//   -Name                  switches an active person off for this one entry
// A name starts with a letter, so "+5%" and "-3 days" stay plain text.

const WORD = String.raw`\p{L}[\p{L}\p{N}_'’-]*`;
const NAME = String.raw`(?:"([^"]+)"|(${WORD}))`;
/** The sign as regex source: `+` needs an escape. */
const esc = (sign: "+" | "-") => (sign === "+" ? "\\+" : "-");
const END = String.raw`(?=\s|$|[,.;:!?)])`;

function tokens(sign: "+" | "-", text: string, last: boolean): string[] {
  const names: string[] = [];
  const re = new RegExp(String.raw`(?<=^|\s)${esc(sign)}${NAME}${END}`, "gu");
  for (const m of text.matchAll(re)) {
    // A bare name still being typed (nothing after it yet) is not a token yet.
    if (!last && m[2] !== undefined && m.index + m[0].length === text.length) continue;
    const name = (m[1] ?? m[2]).trim();
    if (!names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
  }
  return names;
}

/** Names of the `+` tokens. Without `last`, a token still being typed is left out. */
export const plusNames = (text: string, last: boolean) => tokens("+", text, last);

/** Names of the `-` tokens that match an active person, in the case of the active name. */
export function minusNames(text: string, last: boolean, active: string[]): string[] {
  return tokens("-", text, last).flatMap((n) => active.filter((a) => a.toLowerCase() === n.toLowerCase()));
}

/** The text that is saved: `+Name` reads as `Name`, `-Name` of an active person goes away. */
export function composeText(text: string, active: string[]): string {
  const isActive = (n: string) => active.some((a) => a.toLowerCase() === n.toLowerCase());
  const plus = new RegExp(String.raw`(?<=^|\s)\+${NAME}${END}`, "gu");
  const minus = new RegExp(String.raw`(?<=^|\s)-${NAME}${END}\s?`, "gu");
  return text
    .replace(minus, (all, quoted, bare) => (isActive(quoted ?? bare) ? "" : all))
    .replace(plus, (_all, quoted, bare) => quoted ?? bare)
    .replace(/\s{2,}/g, " ")
    .trim();
}

export type PersonHint = { kind: "plus" | "minus"; text: string };

/** The `+` or `-` token being typed at the end of the line, or null. `-` only counts while a person is active. */
export function personHint(line: string, anyActive: boolean): PersonHint | null {
  for (const [sign, kind] of [["+", "plus"], ["-", "minus"]] as const) {
    if (kind === "minus" && !anyActive) continue;
    const m = new RegExp(String.raw`(?:^|\s)${esc(sign)}(?:"([^"]*)|(${WORD})?)$`, "u").exec(line);
    if (m) return { kind, text: m[1] ?? m[2] ?? "" };
  }
  return null;
}

/** The trailing token being typed, as a regex source for replacing it. */
export const TRAILING = (sign: "+" | "-") => new RegExp(String.raw`(?<=^|\s)${esc(sign)}(?:"[^"]*|${WORD})?$`, "u");

/** A name as typed in the line: quoted when it has spaces. */
export const quoteName = (name: string) => (/\s/.test(name) ? `"${name}"` : name);
