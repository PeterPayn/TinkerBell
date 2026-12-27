// Overlay lifecycle and the Back button.
import { topLayer } from "../back.js";
import { createBriefView } from "../brief-view.js";
import { MODAL_LAYERS, firstFocus, modalPlan, shouldRestore, tabTarget } from "../overlay.js";
import { leaveBatch } from "./batch-page.js";
import { stopEdit } from "./capture.js";
import { cels, closeCompose, closePop, composeOpen } from "./composer.js";
import { els } from "./dom.js";
import { ask, toast } from "./feedback.js";
import { closeFocus } from "./focus.js";
import { buzz } from "./joy.js";
import { render } from "./list.js";
import { closeDrawer, openDrawer } from "./menu.js";
import { closeScan, stopScan } from "./receive.js";
import { session } from "./session.js";
import { persist, restored, state, storageBlocked } from "./store.js";
import { endTour } from "./tour.js";
import { clean } from "./util.js";

export let briefView;
export let layerEl, fullPages, pageBehind;

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
const LAYER_CLOSED = { scan: stopScan }; // work a layer must always undo, whichever way it was closed
const openers = new Map(); // layer -> the element that opened it
let wasOpen = {};
let focusNow = null, focusBefore = null; // the last two focused elements: the opener when a layer moves focus itself
const isLive = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
const focusables = (root) => [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0); // not isLive: a layer fading in is still visibility:hidden for a frame
function firstTarget(key) {
  const el = layerEl[key];
  if (key === "ask") return firstFocus([!els.askNo.hidden && els.askNo, els.askYes]); // Cancel is the safe first target
  return firstFocus([el.querySelector(".page-head button"), focusables(el)[0]]);
}
// A layer that is fading in can still be visibility:hidden for a frame or two, and a hidden element cannot take focus: try now, then once per frame.
function takeFocus(el, layer, tries = 12) {
  if (!el) return;
  el.focus({ preventScroll: true });
  if (document.activeElement === el || tries <= 0) return;
  requestAnimationFrame(() => {
    if (layerEl[layer].hidden || layerEl[layer].contains(document.activeElement) || el.closest("[inert]")) return;
    takeFocus(el, layer, tries - 1);
  });
}
function syncLayers(shown) {
  const open = openLayers();
  const plan = modalPlan(open, topLayer(open));
  for (const k of MODAL_LAYERS) layerEl[k].inert = Boolean(open[k]) && k !== plan.top;
  for (const el of pageBehind) el.inert = plan.pageInert;
  for (const k of MODAL_LAYERS) {
    const now = Boolean(open[k]);
    if (now === Boolean(wasOpen[k])) continue;
    const el = layerEl[k];
    if (now) {
      const a = document.activeElement;
      openers.set(k, a && a !== document.body && !el.contains(a) ? a : focusBefore);
      if (plan.top === k && !el.contains(document.activeElement)) takeFocus(firstTarget(k), k);
    } else {
      LAYER_CLOSED[k]?.();
      const a = document.activeElement;
      const held = !a || a === document.body || el.contains(a);
      if (el.contains(a)) a.blur(); // drops the keyboard of a text field that was open in the layer
      const op = openers.get(k);
      openers.delete(k);
      if (held && op && shouldRestore({
        connected: op.isConnected, inert: Boolean(op.closest("[inert]")), visible: isLive(op),
        textField: op.matches("input:not([type=date]), textarea"), touch: matchMedia("(pointer: coarse)").matches,
      })) op.focus({ preventScroll: true });
      else if (held && plan.top) takeFocus(firstTarget(plan.top), plan.top); // the opener is gone: stay inside the layer that is live now
    }
  }
  wasOpen = open;
  for (const p of shown ?? []) if (fullPages.includes(p) && !p.hidden) p.querySelector(".card").scrollTop = 0;
}

// ---- Back: the phone's Back button or gesture closes the topmost layer; on the plain list it puts the app away
// (minimize, as Android does since 12: a half-typed line survives). In a plain browser Escape does the same, for tests.
const BACK_CLOSE = {
  briefPrompt: () => briefView.dismiss(),
  briefDeck: () => briefView.close(),
  ask: () => (els.askNo.hidden ? els.askYes : els.askNo).click(),
  drawer: closeDrawer,
  actions: () => { els.actSheet.hidden = true; },
  filter: () => { els.fSheet.hidden = true; },
  batch: leaveBatch,
  settings: () => { els.settings.hidden = true; },
  about: () => { els.about.hidden = true; },
  help: () => { els.help.hidden = true; },
  focus: closeFocus,
  scan: closeScan,
  sheet: () => els.closeSheet.click(), // the same path as Close: it asks whether the PC took the lines
  tour: endTour,
  pop: closePop,
  compose: closeCompose,
  edit: async () => {
    if (clean(els.field.value) === clean(session.editFrom)) { stopEdit(); return; }
    if (await ask("Your change has not been saved.", "Discard change", "Keep editing", "Discard your change?", "danger")) stopEdit();
    else els.field.focus(); // Keep editing: straight back into the line
  },
};
export function openLayers() {
  return {
    briefPrompt: Boolean(briefView && !briefView.prompt.hidden), briefDeck: Boolean(briefView && !briefView.page.hidden),
    ask: !els.ask.hidden, drawer: !els.drawer.hidden, actions: !els.actSheet.hidden, filter: !els.fSheet.hidden,
    batch: !els.batch.hidden, settings: !els.settings.hidden, about: !els.about.hidden, help: !els.help.hidden, focus: !els.focus.hidden,
    scan: !els.scan.hidden, sheet: !els.sheet.hidden, tour: !els.tour.hidden,
    pop: cels.pop.classList.contains("open") || cels.duePop.classList.contains("open"), compose: composeOpen, edit: Boolean(session.editingId || session.editingLap),
  };
}
/** Closes the topmost layer. Returns false when only the plain list was showing. */
export function closeTop() {
  const top = topLayer(openLayers());
  if (!top) return false;
  BACK_CLOSE[top]();
  return true;
}

export function initLayers() {
  // ---- overlay lifecycle (UX2): one place for inert, first focus, Tab containment, focus restoration and cleanup.
  // It watches the layers' hidden state, so every open and close path (Back, Escape, buttons) behaves the same.
  // The order of layers is the Back stack in back.js; no second stack.
  briefView = createBriefView({ state: () => state, persist, refresh: render, toast, buzz,
    idle: () => restored && !storageBlocked && !Object.values(openLayers()).some(Boolean) && !els.field.value.trim() });
  fullPages = [els.sheet, els.scan, els.focus, els.help, els.about, els.settings, els.batch];
  layerEl = { briefPrompt: briefView.prompt, briefDeck: briefView.page, ask: els.ask, drawer: els.drawer, actions: els.actSheet, filter: els.fSheet, batch: els.batch, settings: els.settings, about: els.about, help: els.help, focus: els.focus, scan: els.scan, sheet: els.sheet };
  pageBehind = ["header", "nav#filters", "#searchbar", "main", "footer"].map((q) => document.querySelector(q)).filter(Boolean);
  document.addEventListener("focusin", (e) => { if (e.target !== focusNow) { focusBefore = focusNow; focusNow = e.target; } });
  new MutationObserver((muts) => syncLayers(muts.map((m) => m.target)))
    .observe(document.body, { subtree: true, attributes: true, attributeFilter: ["hidden"], attributeOldValue: false });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const open = openLayers();
    const top = modalPlan(open, topLayer(open)).top;
    if (!top) return;
    const to = tabTarget(focusables(layerEl[top]), document.activeElement, e.shiftKey);
    if (to) { e.preventDefault(); to.focus(); }
  });

  els.menuBtn.addEventListener("click", openDrawer);
  els.drawer.addEventListener("click", (e) => { if (e.target === els.drawer) closeDrawer(); });
  els.helpClose.addEventListener("click", () => { els.help.hidden = true; });
  els.aboutClose.addEventListener("click", () => { els.about.hidden = true; });
}
