// Import from files the user drops on a window or picks with a button.

import { api, type ImportReport } from "./api";
import { errorText } from "./errors";

/** One plain sentence for an import result. */
export function describe(r: ImportReport): string {
  if (r.added === 0 && r.skipped === 0 && r.failed === 0) return "Nothing to import.";
  const parts = [`${r.added} new`];
  if (r.skipped) parts.push(`${r.skipped} already imported`);
  if (r.failed) parts.push(`${r.failed} not readable`);
  return `Import: ${parts.join(", ")}.`;
}

/** Imports the files one by one and returns the message to show. */
export async function importFiles(files: File[]): Promise<string> {
  const total: ImportReport = { added: 0, skipped: 0, failed: 0 };
  const problems: string[] = [];
  for (const f of files) {
    try {
      const r = await api.importFile(f.name, await f.text());
      total.added += r.added;
      total.skipped += r.skipped;
      total.failed += r.failed;
    } catch (e) {
      problems.push(`${f.name}: ${errorText(e)}`);
    }
  }
  return [...problems, ...(files.length > problems.length ? [describe(total)] : [])].join(" ");
}

/** Makes the whole window a drop target for files. Returns the cleanup. */
export function listenForDrops(done: (message: string) => void): () => void {
  const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
  const over = (e: DragEvent) => {
    if (hasFiles(e)) e.preventDefault();
  };
  const drop = async (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    done(await importFiles([...(e.dataTransfer?.files ?? [])]));
  };
  window.addEventListener("dragover", over);
  window.addEventListener("drop", drop);
  return () => {
    window.removeEventListener("dragover", over);
    window.removeEventListener("drop", drop);
  };
}
