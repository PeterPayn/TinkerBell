// The `#word` readers of the Spark line. No imports, so node tests can load it (tools/batch.test.mjs).

// Names of the `#word` tokens in a line. Without `last`, a token still being
// typed (no space after it yet) is left out.
export function tokenNames(text: string, last: boolean): string[] {
  const names: string[] = [];
  for (const m of text.matchAll(/(?<=^|\s)#([^\s#]+)/g)) {
    if (!last && m.index + m[0].length === text.length) continue;
    if (!names.some((n) => n.toLowerCase() === m[1].toLowerCase())) names.push(m[1]);
  }
  return names;
}

export const stripTokens = (text: string) => text.replace(/(?<=^|\s)#[^\s#]+\s?/g, "").trim();
