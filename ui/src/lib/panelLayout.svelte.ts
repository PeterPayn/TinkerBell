import { onMount, tick } from "svelte";
import { ms } from "./motion";
import { api, type List, type Row } from "./api";

export function createPanelLayout(ctx: { selected: number | null; rows: Row[]; inView: boolean; list: List }) {
  // The pointer on the entry panel's left border, level with the selected row: it ties the panel to its row.
  // It glides when the selection or the rows move; scrolling moves it at once. Off-screen rows: it waits at the edge.
  let pointer = $state<{ x: number; y: number; edge: boolean; clip: string } | null>(null);
  const POINTER_HALF = 140; // half the height of the glowing stretch of the border (fades out over a few rows); keep in step with .d-pointer
  let pointerScroll = $state(false);
  let pointerTimer: ReturnType<typeof setTimeout>;
  function placePointer() {
    const row = ctx.selected === null || ctx.inView ? null : document.querySelector<HTMLElement>(".row.sel");
    const view = row?.closest<HTMLElement>(".rows");
    const det = document.querySelector<HTMLElement>(".main-body .panel-stack .detail");
    if (!row || !view || !det) return void (pointer = null);
    const r = row.getBoundingClientRect(), v = view.getBoundingClientRect();
    const mid = r.top + r.height / 2;
    const y = Math.min(Math.max(mid, v.top + 12), v.bottom - 12);
    // The stretch never reaches past the panel's own top or bottom.
    const d = det.getBoundingClientRect();
    const clip = `inset(${Math.max(0, d.top - (y - POINTER_HALF))}px 0 ${Math.max(0, y + POINTER_HALF - d.bottom)}px 0)`;
    pointer = { x: d.left, y, edge: y !== mid, clip };
  }
  // After a resize (maximize, restore, snap) the panel width and row positions settle a moment later than the event:
  // place now, after the DOM update, and after the next two frames, so the pointer never stays at the old spot.
  function placeSettled() {
    placePointer();
    void tick().then(placePointer);
    requestAnimationFrame(() => { placePointer(); requestAnimationFrame(placePointer); });
  }
  function scrolled() {
    pointerScroll = true;
    placePointer();
    clearTimeout(pointerTimer);
    pointerTimer = setTimeout(() => (pointerScroll = false), 120);
  }
  onMount(() => {
    document.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", placeSettled);
    return () => {
      document.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", placeSettled);
    };
  });
  $effect(() => {
    void [ctx.selected, ctx.rows, ctx.inView, ctx.list];
    // Once now, once more when the rows have glided into place.
    tick().then(placePointer);
    const t = setTimeout(placePointer, ms() * 1.2);
    return () => clearTimeout(t);
  });

  // The divider between the list and the panel on the right (Today or an entry): drag it, or focus it and use the
  // arrow keys; a double-click puts it back. The chosen width is saved in the database, so it stays across views and
  // restarts. A small window narrows the panel further; the saved width comes back when the window grows.
  const DETAIL_MIN = 320, DETAIL_MAX = 720, LIST_MIN = 420, SPLIT_STEP = 16;
  let mainBody = $state<HTMLElement>();
  let savedDetailW = $state<number | null>(null);
  let splitRoom = $state(0); // width shared by the list and the panel
  let splitting = $state(false);
  const detailMax = $derived(Math.max(DETAIL_MIN, Math.min(DETAIL_MAX, splitRoom - LIST_MIN)));
  const fitDetail = (w: number) => Math.round(Math.min(Math.max(w, DETAIL_MIN), detailMax));
  const detailW = $derived(savedDetailW === null ? null : fitDetail(savedDetailW));
  function measureSplit() {
    if (!mainBody) return;
    const side = mainBody.querySelector<HTMLElement>(":scope > .lists");
    const inFlow = side && getComputedStyle(side).position !== "fixed";
    splitRoom = mainBody.clientWidth - (inFlow ? side.offsetWidth : 0);
  }
  onMount(() => {
    api.detailWidth().then((w) => (savedDetailW = w)).catch(() => {});
    const ro = new ResizeObserver(() => { measureSplit(); placeSettled(); });
    if (mainBody) ro.observe(mainBody);
    const det = mainBody?.querySelector<HTMLElement>(".panel-stack .detail");
    if (det) ro.observe(det);
    measureSplit();
    return () => ro.disconnect();
  });
  const panelW = () => mainBody?.querySelector<HTMLElement>(".panel-stack .detail")?.offsetWidth ?? 380;
  function setDetailW(w: number) {
    savedDetailW = fitDetail(w);
    void tick().then(placePointer);
  }
  const saveDetailW = () => void api.setDetailWidth(savedDetailW).catch(() => {});
  function splitDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    measureSplit();
    const bar = e.currentTarget as HTMLElement;
    const startX = e.clientX, startW = panelW();
    bar.setPointerCapture(e.pointerId);
    splitting = true;
    const move = (ev: PointerEvent) => setDetailW(startW - (ev.clientX - startX));
    // Fires after pointerup and pointercancel, and also when the divider goes away mid-drag, so the drag always ends.
    const up = () => {
      splitting = false;
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("lostpointercapture", up);
      saveDetailW();
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("lostpointercapture", up);
  }
  function splitKey(e: KeyboardEvent) {
    const w = panelW();
    const next = e.key === "ArrowLeft" ? w + SPLIT_STEP : e.key === "ArrowRight" ? w - SPLIT_STEP : e.key === "Home" ? DETAIL_MAX : e.key === "End" ? DETAIL_MIN : null;
    if (next === null) return;
    e.preventDefault();
    setDetailW(next);
    saveDetailW();
  }
  function splitReset() {
    savedDetailW = null;
    void tick().then(placePointer);
    saveDetailW();
  }
  return { DETAIL_MIN, get mainBody() { return mainBody; }, set mainBody(value: HTMLElement | undefined) { mainBody = value; }, get splitting() { return splitting; }, get detailW() { return detailW; }, get detailMax() { return detailMax; }, get pointer() { return pointer; }, get pointerScroll() { return pointerScroll; }, splitDown, splitKey, splitReset };
}
