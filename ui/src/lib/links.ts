// Links in an entry's text. Only what the shell's `open_url` accepts (crates/tinkerbell-app/src/main.rs) opens:
// https, under 200 characters, plain URL characters. Keep the two in step.
export interface Link {
  url: string;
  /** False for http links and anything the shell would refuse: shown as text. */
  opens: boolean;
}

const OPENABLE = /^https:\/\/[A-Za-z0-9\-._~:/?=&%#]+$/;

export function findLinks(text: string): Link[] {
  const seen = new Set<string>();
  const out: Link[] = [];
  for (const m of text.match(/https?:\/\/[^\s<>"')]+/g) ?? []) {
    const url = m.replace(/[.,;:!?]+$/, "");
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ url, opens: url.length < 200 && OPENABLE.test(url) });
  }
  return out;
}
