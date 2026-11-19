// Dragging entries inside TinkerBell (rows onto a status, folder or person).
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
