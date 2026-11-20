// Dragging entries inside TinkerBell (rows onto a status, tag or person).
// A custom type keeps this apart from file drops (see drop.ts).
export const MIME = "application/x-tinkerbell-entries";

const hasEntries = (e: DragEvent) => e.dataTransfer?.types.includes(MIME) ?? false;

function readIds(e: DragEvent): number[] {
  try {
    const ids = JSON.parse(e.dataTransfer?.getData(MIME) ?? "[]");
    return Array.isArray(ids) ? ids.filter((x) => typeof x === "number") : [];
  } catch {
    return [];
  }
}

/** Svelte action: makes an element a drop target. Without `ondrop` it stays inert. */
export function droppable(node: HTMLElement, opts: { ondrop?: (ids: number[]) => void }) {
  let depth = 0;
  const live = (e: DragEvent) => !!opts.ondrop && hasEntries(e);
  const over = (e: DragEvent) => {
    if (!live(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  };
  const enter = (e: DragEvent) => {
    if (!live(e)) return;
    depth++;
    node.classList.add("drop");
  };
  const leave = (e: DragEvent) => {
    if (!live(e)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) node.classList.remove("drop");
  };
  const drop = (e: DragEvent) => {
    if (!live(e)) return;
    e.preventDefault();
    depth = 0;
    node.classList.remove("drop");
    const ids = readIds(e);
    if (ids.length > 0) opts.ondrop?.(ids);
  };
  node.addEventListener("dragover", over);
  node.addEventListener("dragenter", enter);
  node.addEventListener("dragleave", leave);
  node.addEventListener("drop", drop);
  return {
    update(next: { ondrop?: (ids: number[]) => void }) {
      opts = next;
    },
    destroy() {
      node.removeEventListener("dragover", over);
      node.removeEventListener("dragenter", enter);
      node.removeEventListener("dragleave", leave);
      node.removeEventListener("drop", drop);
    },
  };
}

// Reordering tags or persons in the sidebar: drag a row, drop it on the upper
// half of another row (goes before) or the lower half (goes after).
const REORDER = "application/x-tinkerbell-reorder";

/** Svelte action: a row that can be dragged to a new place among rows of the same `kind`. */
export function reorderable(
  node: HTMLElement,
  opts: { kind: string; id: number; accept?: (dragId: number) => boolean; onreorder: (dragId: number, targetId: number, after: boolean) => void },
) {
  node.draggable = true;
  const read = (e: DragEvent): number | null => {
    if (!e.dataTransfer?.types.includes(REORDER)) return null;
    // Data is hidden during dragover; the kind travels in the type list instead.
    return e.dataTransfer.types.includes(`${REORDER}.${opts.kind}`) ? 0 : null;
  };
  const clear = () => node.classList.remove("drop-before", "drop-after");
  const start = (e: DragEvent) => {
    if (!e.dataTransfer) return;
    e.dataTransfer.setData(REORDER, String(opts.id));
    e.dataTransfer.setData(`${REORDER}.${opts.kind}`, "1");
    e.dataTransfer.effectAllowed = "move";
    window.__tbDragId = opts.id;
  };
  const end = () => {
    window.__tbDragId = undefined;
  };
  const over = (e: DragEvent) => {
    const dragId = window.__tbDragId;
    if (read(e) === null || dragId === undefined || dragId === opts.id || (opts.accept && !opts.accept(dragId))) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    const r = node.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    node.classList.toggle("drop-after", after);
    node.classList.toggle("drop-before", !after);
  };
  const drop = (e: DragEvent) => {
    const dragId = window.__tbDragId;
    if (read(e) === null || dragId === undefined || dragId === opts.id || (opts.accept && !opts.accept(dragId))) return;
    e.preventDefault();
    const r = node.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    clear();
    opts.onreorder(dragId, opts.id, after);
  };
  node.addEventListener("dragstart", start);
  node.addEventListener("dragend", end);
  node.addEventListener("dragover", over);
  node.addEventListener("dragleave", clear);
  node.addEventListener("drop", drop);
  return {
    update(next: typeof opts) {
      opts = next;
    },
    destroy() {
      node.removeEventListener("dragstart", start);
      node.removeEventListener("dragend", end);
      node.removeEventListener("dragover", over);
      node.removeEventListener("dragleave", clear);
      node.removeEventListener("drop", drop);
    },
  };
}

/** Svelte action: a row that takes a dragged row of `kind` (a tag or a person) into itself, e.g. a folder. */
export function reorderDrop(node: HTMLElement, opts: { kind: string; onfile: (dragId: number) => void }) {
  const mine = (e: DragEvent) => !!e.dataTransfer?.types.includes(`${REORDER}.${opts.kind}`) && window.__tbDragId !== undefined;
  const over = (e: DragEvent) => {
    if (!mine(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    node.classList.add("drop");
  };
  const leave = () => node.classList.remove("drop");
  const drop = (e: DragEvent) => {
    if (!mine(e)) return;
    e.preventDefault();
    node.classList.remove("drop");
    const id = window.__tbDragId;
    if (id !== undefined) opts.onfile(id);
  };
  node.addEventListener("dragover", over);
  node.addEventListener("dragleave", leave);
  node.addEventListener("drop", drop);
  return {
    update(next: typeof opts) {
      opts = next;
    },
    destroy() {
      node.removeEventListener("dragover", over);
      node.removeEventListener("dragleave", leave);
      node.removeEventListener("drop", drop);
    },
  };
}

declare global {
  interface Window {
    __tbDragId?: number;
  }
}
