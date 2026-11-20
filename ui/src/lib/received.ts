// The big box after a scan: green Received with the counts, or red Incomplete with the reason.
// Kept free of app imports so it can be tested alone (tools/received.test.mjs).
import type { ImportResult, Received } from "./phoneimport";

/** The counts are what arrived; the phone names the same counts before it sends. `fallback` is used when no line or task count applies (old payloads). */
export function receivedOf(r: ImportResult, lines: number, tasks: number, fallback: string): Received {
  const n = (c: number, one: string, many = `${one}s`) => `${c} ${c === 1 ? one : many}`;
  const parts = [lines ? n(lines, "line") : "", tasks ? n(tasks, "PC task") : ""].filter(Boolean);
  const what = parts.length ? parts.join(", ") : fallback;
  const problems: string[] = [];
  if (r.skipped > 0) problems.push(`${r.skipped} left undecided.`);
  if (r.failed > 0) problems.push(`${r.failed} could not be saved, scan again.`);
  if (problems.length) return { ok: false, headline: "Incomplete", problem: `${problems.join(" ")} Answer Not yet on the phone.`, titles: r.titles };
  return { ok: true, headline: `Received: ${what}`, problem: "", titles: r.titles };
}
