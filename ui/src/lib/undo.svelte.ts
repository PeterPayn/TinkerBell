import { errorText } from "./errors";
export function createUndo(ctx: { surface: () => void; say: (message: string) => void; refresh: () => void; fail: (message: string) => void }) {
  let undo = $state<{ label: string; run: () => Promise<void> } | null>(null);
  let undoTimer: ReturnType<typeof setTimeout>;
  let hovered = false;
  // Undo history: every offered Undo also goes on a stack, so Ctrl+Z keeps stepping back after the toast is gone.
  const UNDO_DEPTH = 50;
  const undoStack: { label: string; run: () => Promise<void> }[] = [];

  function offerUndo(label: string, run: () => Promise<void>) {
    ctx.surface();
    undo = { label, run };
    undoStack.push(undo);
    if (undoStack.length > UNDO_DEPTH) undoStack.shift();
    if (hovered) clearTimeout(undoTimer);
    else startTimer();
  }
  const UNDO_SHOWN_MS = 8000;
  function startTimer() {
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => (undo = null), UNDO_SHOWN_MS);
  }
  /** Hovering the box keeps it; the full display time starts again when the pointer leaves (owner rule, 2026-11-30). */
  function hover(on: boolean) {
    hovered = on;
    if (undo === null) return;
    if (on) clearTimeout(undoTimer);
    else startTimer();
  }
  /** The toast button and Ctrl+Z: undo the latest change, then the one before it, and so on. */
  async function undoDelete() {
    const job = undoStack.pop();
    undo = null;
    hovered = false;
    if (!job) return;
    try {
      await job.run();
      ctx.say(`Undone: ${job.label}`);
    } catch (e) {
      ctx.fail(errorText(e));
    }
    ctx.refresh();
  }
  function handleKey(e: KeyboardEvent, typing: (target: EventTarget | null) => boolean) {
    if (e.key !== "z" || !(e.ctrlKey || e.metaKey) || e.shiftKey || typing(e.target)) return false;
    e.preventDefault();
    void undoDelete();
    return true;
  }
  return { get undo() { return undo; }, hover, offerUndo, undoDelete, handleKey };
}
