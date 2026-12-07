import { tick, untrack } from "svelte";
import { api, type Tag } from "./api";

type Context = {
  readonly row: Tag[];
  readonly chips: Tag[];
  readonly pHidden: number;
  readonly pItems: { key: string }[];
  personCap: number;
  readonly PERSON_MAX: number;
  readonly PERSON_ROW: number;
  isSelected: (tag: Tag) => boolean;
};

/** Fit and fold Spark without changing the user's dragged size. */
export function createSparkSize(ctx: Context) {
  // Layout (N13): one layout at every width. Thin grip row, then the top line
  // (chips left, buttons right), then the field. Height comes first, width
  // second: when the top line is too narrow, tag chips fold into "+N".
  const MIN_H = 56;
  let width = $state(window.innerWidth);
  const MAX_H = 220;
  let grid: HTMLDivElement;
  let chipsEl: HTMLDivElement | undefined = $state();
  let shown = $state(Infinity); // unselected tag ctx.chips shown before "+N"
  let shownSel = $state(Infinity); // selected tag ctx.chips shown (they only fold when even they do not fit)
  // Selected tags always stay in the visible row, in row order. Only unselected ones fold into "+N" first.
  let visibleRow = $derived.by(() => {
    let free = shown;
    let sel = shownSel;
    return ctx.row.filter((t) => (ctx.isSelected(t) ? sel-- > 0 : free-- > 0));
  });
  let totalTags = $derived(new Set([...ctx.chips, ...ctx.row].map((t) => t.name.toLowerCase())).size);
  // "+N" lights up when a selected tag is hidden in it.
  let hiddenSelected = $derived(ctx.row.some((t) => ctx.isSelected(t) && !visibleRow.some((v) => v.id === t.id)));

  // The height the layout needs. The long empty chin below the line was an automatic size
  // (the card used to ask for the maximum). Now only the content decides, plus whatever
  // taller size the user dragged (`userH`).
  // A window taller than a fresh one (64 px) at load was restored from the user's last size: keep it.
  let userH = $state(window.innerHeight > 70 ? window.innerHeight : 0);
  function needed(): number {
    const content = Math.min(MAX_H, Math.max(MIN_H, grid ? grid.offsetHeight : 0));
    return Math.max(content, userH);
  }
  // One line or many: only a height the user chose (dragged, or restored from last time) makes the
  // input multi-line. Automatic growth (the brief card, a popover) never does, so Spark returns to
  // one line when the card closes.
  const SECOND_LINE = 28;
  let winH = $state(window.innerHeight);
  let singleH = $state(MIN_H);
  let multi = $derived(userH > 0 && Math.min(userH, winH) - singleH >= SECOND_LINE);
  const natural = () => (multi ? singleH : Math.min(MAX_H, Math.max(MIN_H, grid ? grid.offsetHeight : 0)));
  function measureSingle() {
    if (!multi && grid) singleH = Math.min(MAX_H, Math.max(MIN_H, grid.offsetHeight));
  }
  // `snap`: set the height to what the layout needs. Otherwise only grow when
  // the window is too short, so a taller window the user dragged stays as it is.
  // Spark remembers the heights it recently asked the shell for (`autoHs`, oldest first; two quick
  // resizes can report after each other). A resize to one of them is the layout; any other height is
  // the user dragging the edge, and that height is kept. No timing guess, so a fast drag right after
  // an automatic resize is never lost. Dragging back down to the content's height clears it.
  const SHELL_MAX_H = 380; // set_spark_height clamps to 56..380 (main.rs)
  let autoHs: number[] = [];
  let sized = false;
  function setHeight(h: number) {
    sized = true;
    const want = Math.round(Math.min(SHELL_MAX_H, Math.max(MIN_H, h)));
    autoHs = [...autoHs.slice(-7), want];
    return api.setSparkHeight(h).then((set) => {
      const i = autoHs.indexOf(want);
      if (i >= 0) autoHs[i] = set;
    });
  }
  function noteUserSize() {
    const h = window.innerHeight;
    const i = autoHs.findIndex((a) => Math.abs(h - a) <= 1);
    if (i >= 0) {
      autoHs = autoHs.slice(i); // the older ones are done; the window may report this height again
      return;
    }
    autoHs = [];
    userH = h > natural() + 6 ? h : 0;
  }
  // At start a window taller than its content was restored from the user's saved size.
  setTimeout(() => { if (!sized && window.innerHeight > natural() + 6) userH = window.innerHeight; }, 300);
  function fit(snap: boolean) {
    measureSingle();
    const need = needed();
    if (snap ? Math.abs(window.innerHeight - need) > 1 : window.innerHeight < need) {
      setHeight(need).catch(() => {});
    }
  }
  // While a fold measures, a "+N" that was on screen stays put. Without that, the first step (all chips
  // shown) would take it away and the last step bring it back, and it would blink with every refold.
  let folding = $state(0);
  let keepMore = $state(false);
  let keepPersonMore = $state(false);
  // A "+N" that fades out keeps its last number instead of showing "+0".
  let lastMore = 1;
  let lastPersonMore = 1;
  const moreLabel = (n: number) => (n > 0 ? (lastMore = n) : lastMore);
  const personMoreLabel = (n: number) => (n > 0 ? (lastPersonMore = n) : lastPersonMore);
  // Only the newest fold may run: an older one stops at its next step. Without this, a fold started
  // by the values another fold just changed could keep re-triggering itself and never stop.
  let foldRun = 0;
  async function fold() {
    // The caller is an effect that must watch only its own key, not the values folding reads and
    // changes (that made the effect re-run itself).
    untrack(() => {
      if (folding === 0) {
        keepMore = visibleRow.length < totalTags;
        keepPersonMore = ctx.pHidden > 0;
      }
      // `folding++` reads `folding` before it writes it. Outside untrack, the calling effect would
      // watch `folding`, and the `folding--` below would start the next fold: an endless loop.
      folding++;
    });
    const run = ++foldRun;
    try {
      await untrack(() => foldSteps(run));
    } finally {
      folding--;
    }
  }
  async function foldSteps(run: number) {
    shown = Infinity;
    shownSel = Infinity;
    ctx.personCap = ctx.PERSON_MAX;
    await tick();
    if (run !== foldRun) return;
    const over = () => !!chipsEl && chipsEl.scrollWidth > chipsEl.clientWidth && run === foldRun;
    // Spare width shows more people. When short, tags and people give way together at about 2 tags to 1 person
    // (in doubt, tags win): a person slot goes only while people outnumber half the tags; otherwise a tag folds.
    let n = ctx.row.filter((t) => !ctx.isSelected(t)).length;
    const selCount = ctx.row.length - n;
    while (over()) {
      const tags = selCount + n;
      if (ctx.personCap > ctx.PERSON_ROW && ctx.pItems.length > Math.max(1, Math.ceil(tags / 2))) ctx.personCap--;
      else if (n > 0) { n--; shown = n; }
      else if (ctx.personCap > ctx.PERSON_ROW) ctx.personCap--;
      else break;
      await tick();
    }
    // No room even for the selected ones: the last of them fold into "+N", which lights up.
    let s = ctx.row.filter((t) => ctx.isSelected(t)).length;
    while (over() && s > 0) {
      s--;
      shownSel = s;
      await tick();
    }
  }
  // First start (no saved size): measure what about 4 tags and 3 people need and ask the shell
  // for that width once. The shell ignores it when a size was saved.
  let measured = false;
  function firstWidth() {
    if (measured || !chipsEl) return;
    measured = true;
    const GAP = 6;
    const probe = (cls: string, text: string) => {
      const b = document.createElement("button");
      b.className = cls;
      b.textContent = text;
      b.style.visibility = "hidden";
      b.style.position = "absolute";
      chipsEl!.append(b);
      const w = b.offsetWidth + GAP;
      b.remove();
      return w;
    };
    const tag = probe("chip tagchip", "project");
    const person = probe("chip personchip", "Frank");
    const more = probe("chip more", "+9");
    const kids = [...chipsEl.children] as HTMLElement[];
    const fixed = kids
      .filter((k) => !k.classList.contains("tagchip") && !k.classList.contains("personchip") && !k.classList.contains("more"))
      .reduce((sum, k) => sum + k.offsetWidth + GAP, 0);
    const hasPersonSep = ctx.pItems.length > 0;
    const sep = hasPersonSep ? 0 : 1 + GAP;
    const need = fixed + sep + 4 * tag + 3 * person + 2 * more;
    const chrome = window.innerWidth - chipsEl.clientWidth;
    api.sparkFirstWidth(Math.ceil(need + chrome)).catch(() => {});
  }
  return {
    get width() { return width; }, set width(value: number) { width = value; },
    get winH() { return winH; }, set winH(value: number) { winH = value; },
    get grid() { return grid; }, set grid(value: HTMLDivElement) { grid = value; },
    get chipsEl() { return chipsEl; }, set chipsEl(value: HTMLDivElement | undefined) { chipsEl = value; },
    get visibleRow() { return visibleRow; }, get totalTags() { return totalTags; },
    get hiddenSelected() { return hiddenSelected; }, get multi() { return multi; },
    get folding() { return folding; }, get keepMore() { return keepMore; },
    get keepPersonMore() { return keepPersonMore; },
    moreLabel, personMoreLabel, measureSingle, noteUserSize, fit, fold, firstWidth,
  };
}
