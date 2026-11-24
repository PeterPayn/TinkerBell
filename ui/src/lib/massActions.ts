import { api, type Row, type Status, type TagNode, type PersonCount, type BatchOperation } from "./api";
import { playRows, resetRows, type Fx } from "./rowfx";

type Job = { title: string; text: string; action: string; danger: boolean; run: () => Promise<void> };
type Context = {
  rows: Row[]; checked: Set<number>; ask: Job | null; alert: string;
  tags: TagNode[]; filters: number[]; persons: PersonCount[];
  refresh: () => void; offerUndo: (label: string, run: () => Promise<void>) => void;
  deleted: (id: number) => void;
};
export function createMassActions(ctx: Context) {
  const plural = (n: number) => (n === 1 ? "1 entry" : `${n} entries`);
  function moved(label: string, back: () => Promise<void>) {
    ctx.checked = new Set();
    ctx.refresh();
    ctx.offerUndo(label, back);
  }
  const rowsById = () => new Map(ctx.rows.map((r) => [r.id, r]));

  async function dropStatus(ids: number[], status: Status, label: string, fx = false) {
    const by = rowsById();
    const prev = ids.flatMap((id) => {
      const r = by.get(id);
      return r && r.status !== status ? [[id, r.status as Status] as const] : [];
    });
    if (prev.length === 0) return;
    if (prev.length > 1) {
      ctx.ask = {
        title: `Set ${plural(prev.length)} to ${label}?`,
        text: `${plural(prev.length)} will be set to ${label}. Undo stays for 8 seconds.`,
        action: `${label} ${prev.length}`,
        danger: false,
        run: () => applyStatus(prev, status, label, fx),
      };
      return;
    }
    await applyStatus(prev, status, label, fx);
  }

  async function applyStatus(prev: (readonly [number, Status])[], status: Status, label: string, fx = false) {
    const ids = prev.map(([id]) => id);
    // The animation plays first, then the real change; a failed change puts the rows back.
    if (fx) await playRows(ids, status === "done" ? "done" : "reopen");
    let undo: BatchOperation[];
    try {
      undo = await api.applyMany(prev.map(([id]) => ({ kind: "status", id, status })));
    } catch (e) {
      resetRows(ids);
      ctx.alert = String(e);
      return;
    }
    moved(`${plural(prev.length)} set to ${label}.`, async () => { await api.applyMany(undo); });
  }

  /** Deletes the dragged or ticked entries (also the drop target "Deleted" and the Delete button). */
  async function dropDelete(ids: number[], fx = false) {
    const here = new Set(ctx.rows.map((r) => r.id));
    const todo = ids.filter((id) => here.has(id));
    if (todo.length === 0) return;
    if (todo.length > 1) {
      ctx.ask = {
        title: `Delete ${plural(todo.length)}?`,
        text: `${plural(todo.length)} will move to Deleted. You can restore them there. Undo stays for 8 seconds.`,
        action: `Delete ${todo.length}`,
        danger: true,
        run: () => applyDelete(todo, fx),
      };
      return;
    }
    await applyDelete(todo, fx);
  }

  async function applyDelete(todo: number[], fx = false) {
    if (fx) await playRows(todo, "delete");
    let undo: BatchOperation[];
    try {
      undo = await api.applyMany(todo.map((id) => ({ kind: "delete", id })));
    } catch (e) {
      resetRows(todo);
      ctx.alert = String(e);
      return;
    }
    moved(`${plural(todo.length)} deleted.`, async () => { await api.applyMany(undo); });
  }

  /** Brings entries back from Deleted (the Restore button in the Deleted list). */
  async function dropRestore(ids: number[], fx = false) {
    const here = new Set(ctx.rows.map((r) => r.id));
    const todo = ids.filter((id) => here.has(id));
    if (todo.length === 0) return;
    if (todo.length > 1) {
      ctx.ask = {
        title: `Restore ${plural(todo.length)}?`,
        text: `${plural(todo.length)} will come back from Deleted into their lists.`,
        action: `Restore ${todo.length}`,
        danger: false,
        run: () => applyRestore(todo, fx),
      };
      return;
    }
    await applyRestore(todo, fx);
  }

  async function applyRestore(todo: number[], fx = false) {
    if (fx) await playRows(todo, "restore");
    let undo: BatchOperation[];
    try {
      undo = await api.applyMany(todo.map((id) => ({ kind: "restore", id })));
    } catch (e) {
      resetRows(todo);
      ctx.alert = String(e);
      return;
    }
    moved(`${plural(todo.length)} restored.`, async () => { await api.applyMany(undo); });
  }

  // The buttons on a selected or ticked row act on that one row, with its own animation and no confirm window.
  async function rowAct(r: Row, fx: Fx) {
    await playRows([r.id], fx);
    const undo = async () => {
      if (fx === "delete") await api.restoreEntry(r.id);
      else if (fx === "restore") await api.deleteEntry(r.id);
      else await api.setStatus(r.id, r.status as Status);
    };
    try {
      if (fx === "delete") await api.deleteEntry(r.id);
      else if (fx === "restore") await api.restoreEntry(r.id);
      else await api.setStatus(r.id, fx === "done" ? "done" : "open");
    } catch (e) {
      resetRows([r.id]);
      ctx.alert = String(e);
      return;
    }
    ctx.checked = new Set([...ctx.checked].filter((id) => id !== r.id));
    ctx.refresh();
    ctx.offerUndo(fx === "delete" ? "Entry deleted." : fx === "restore" ? "Entry restored." : `Entry set to ${fx === "done" ? "Done" : "Open"}.`, undo);
  }
  // The entry panel's Delete and Done, and the Delete key, take the row's own path (same effect, same Undo toast).
  // An entry that is not in the list (opened from outside it) has no row to play: Delete falls back to a plain delete.
  async function panelDelete(id: number) {
    const r = ctx.rows.find((x) => x.id === id);
    if (r) return rowAct(r, "delete");
    await api.deleteEntry(id);
    ctx.deleted(id);
  }
  async function panelDone(id: number): Promise<boolean> {
    const r = ctx.rows.find((x) => x.id === id);
    if (!r) return false;
    await rowAct(r, "done");
    return true;
  }
  /** Moves onto a tag: the entry gets the tag and leaves the tag(s) shown in the filter. */
  async function dropTag(ids: number[], tagId: number) {
    const target = ctx.tags.find((t) => t.id === tagId);
    if (!target) return;
    if (ids.length > 1) {
      ctx.ask = {
        title: `Move ${plural(ids.length)} to ${target.name}?`,
        text: `${plural(ids.length)} will get the tag ${target.name} and leave the tag you are viewing. Undo stays for 8 seconds.`,
        action: `Move ${ids.length}`,
        danger: false,
        run: () => applyDropTag(ids, tagId),
      };
      return;
    }
    await applyDropTag(ids, tagId);
  }

  async function applyDropTag(ids: number[], tagId: number) {
    const target = ctx.tags.find((t) => t.id === tagId);
    if (!target) return;
    const viewing = (t: number) => ctx.filters.includes(t);
    const plan: { id: number; add: number[]; drop: number[] }[] = [];
    try {
      for (const id of ids) {
        const have = (await api.detail(id)).tags.map((t) => t.id);
        const add = have.includes(tagId) ? [] : [tagId];
        const drop = have.filter((t) => t !== tagId && viewing(t));
        if (add.length > 0 || drop.length > 0) plan.push({ id, add, drop });
      }
    } catch (e) {
      ctx.alert = String(e);
      return;
    }
    if (plan.length === 0) return;
    let undo: BatchOperation[];
    try {
      undo = await api.applyMany(plan.flatMap((p): BatchOperation[] => [
        ...p.add.map((tag_id): BatchOperation => ({ kind: "attach_tag", id: p.id, tag_id })),
        ...p.drop.map((tag_id): BatchOperation => ({ kind: "detach_tag", id: p.id, tag_id })),
      ]));
    } catch (e) {
      ctx.alert = String(e);
      return;
    }
    moved(`${plural(plan.length)} moved to ${target.name}.`, async () => { await api.applyMany(undo); });
  }

  async function dropPerson(ids: number[], personId: number) {
    const target = ctx.persons.find((p) => p.id === personId);
    if (!target) return;
    const by = rowsById();
    const todo = ids.filter((id) => !(by.get(id)?.persons ?? []).includes(target.name));
    if (todo.length === 0) return;
    if (todo.length > 1) {
      ctx.ask = {
        title: `Add ${target.name} to ${plural(todo.length)}?`,
        text: `${target.name} will be added to ${plural(todo.length)}. Undo stays for 8 seconds.`,
        action: `Add to ${todo.length}`,
        danger: false,
        run: () => applyPerson(todo, personId, target.name),
      };
      return;
    }
    await applyPerson(todo, personId, target.name);
  }

  async function applyPerson(todo: number[], personId: number, name: string) {
    let undo: BatchOperation[];
    try {
      undo = await api.applyMany(todo.map((id) => ({ kind: "attach_person", id, person_id: personId })));
    } catch (e) {
      ctx.alert = String(e);
      return;
    }
    moved(`${name} added to ${plural(todo.length)}.`, async () => { await api.applyMany(undo); });
  }
  return { dropStatus, dropDelete, dropRestore, rowAct, panelDelete, panelDone, dropTag, dropPerson };
}
