// WG2: what the Android home-screen widgets show and what they send back. Pure, no native calls.
// The page writes a snapshot after every change; a tick in the Today widget lands in a queue the page applies at its next start.
export const WIDGET_MAX = 12; // rows the Today widget keeps
export const WIDGET_LINK = "tinkerbell-pocket://task/";

/** Snapshot for the widgets from the page's item list (kind, id, text, done, dropped, today, brief, private). */
export function widgetSnapshot(items, now = Date.now()) {
  const open = items.filter((it) => !it.done && !it.dropped);
  const today = open.filter((it) => it.today);
  return {
    v: 1,
    at: Math.floor(now / 1000),
    todayCount: today.length,
    briefCount: open.filter((it) => it.brief !== null && it.brief !== undefined).length,
    today: today.slice(0, WIDGET_MAX).map((it) => ({ key: it.kind + ":" + it.id, text: it.private ? "Private item" : String(it.text ?? "") })),
  };
}

/** The same snapshot as one string, so unchanged snapshots are not written twice. `at` is left out of the comparison. */
export function snapshotBody(snap) {
  return JSON.stringify({ ...snap, at: 0 });
}

/** The task a widget row link opens: "tinkerbell-pocket://task/own:abc" gives "own:abc", anything else null. */
export function taskOfLink(url) {
  const m = /^tinkerbell-pocket:\/\/task\/((?:own|laptop):[A-Za-z0-9_-]+)\/?$/.exec(String(url ?? "").trim());
  return m ? m[1] : null;
}

/** The action queue the widgets leave behind: a JSON array of { key, op: "done", at }. Bad input gives []. */
export function parseQueue(text) {
  let list;
  try { list = JSON.parse(String(text ?? "[]")); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const e of list) {
    if (!e || e.op !== "done" || typeof e.key !== "string" || !/^(own|laptop):[A-Za-z0-9_-]+$/.test(e.key) || seen.has(e.key)) continue;
    seen.add(e.key);
    out.push({ key: e.key, op: "done", at: Number.isFinite(e.at) ? e.at : 0, ...(typeof e.id === "string" ? { id: e.id } : {}) });
  }
  return out;
}

/** Keys from the queue that still need ticking: open and not deleted. isOpen(key) answers from the page's data. */
export function queueToApply(queue, isOpen) {
  return queue.filter((e) => e.op === "done" && isOpen(e.key)).map((e) => e.key);
}

/** iOS uses a durable queue. Never acknowledge until the native task copy saved too.
 * Applying Done is idempotent: a retry cannot reopen a task. Android keeps its existing queue contract. */
export async function drainWidgetQueue(bridge, applyDone, save) {
  const queue = parseQueue((await bridge.takeQueue())?.json);
  if (!queue.length) return 0;
  for (const action of queue) applyDone(action.key);
  await save();
  await bridge.ackQueue({ ids: queue.map((e) => e.id).filter(Boolean) });
  return queue.length;
}
