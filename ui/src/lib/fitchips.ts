// Row chips (tags, people, hand-off) fold into a "+N" chip when the row runs out of room, and unfold again when
// it has more. The title keeps a minimum and shortens with an ellipsis; nothing may overdraw the row.
// The folding is a short transition (max-width, opacity), so the row never jumps.

const MIN_TITLE = 100;
const GAP = 6;

export function fitChips(meta: HTMLElement, _key?: string) {
  const row = meta.closest<HTMLElement>(".row-hit");
  const widths = new WeakMap<HTMLElement, number>();
  let frame = 0;

  function run() {
    frame = 0;
    if (!row) return;
    const chips = [...meta.querySelectorAll<HTMLElement>(".fit")];
    const more = meta.querySelector<HTMLElement>(".more");
    if (!more) return;
    // Natural widths are read while a chip is shown at full size, once.
    for (const c of chips) if (!widths.has(c) && !c.classList.contains("gone") && c.offsetWidth > 0) widths.set(c, Math.ceil(c.offsetWidth));
    if (!widths.has(more)) {
      more.textContent = "+99";
      widths.set(more, Math.ceil(more.offsetWidth) || 40);
    }
    const cs = getComputedStyle(row);
    const inner = row.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const rowGap = parseFloat(cs.columnGap) || 10;
    const others = [...row.children].filter((c) => c !== meta && !c.classList.contains("text") && getComputedStyle(c).position !== "absolute" && (c as HTMLElement).offsetWidth > 0).reduce((n, c) => n + (c as HTMLElement).offsetWidth + rowGap, 0);
    const metaOthers = [...meta.children].filter((c) => !c.classList.contains("fit") && !c.classList.contains("more")).reduce((n, c) => n + (c as HTMLElement).offsetWidth + GAP, 0);
    // Two-row layout: the tags have the line above the title to themselves, so the title keeps no minimum here.
    const two = meta.closest<HTMLElement>(".rows")?.dataset.layout === "two";
    const avail = inner - others - metaOthers - (two ? 0 : MIN_TITLE);
    const sized = chips.filter((c) => widths.has(c));
    const moreW = (widths.get(more) ?? 40) + GAP;
    let keep = 0;
    let used = 0;
    for (const c of sized) {
      const next = used + (widths.get(c) ?? 0) + GAP;
      const rest = sized.length - (keep + 1);
      if (next + (rest > 0 ? moreW : 0) > avail) break;
      used = next;
      keep += 1;
    }
    sized.forEach((c, i) => {
      const gone = i >= keep;
      c.classList.toggle("gone", gone);
      c.style.maxWidth = gone ? "0px" : `${widths.get(c)}px`;
    });
    const hidden = sized.length - keep;
    if (hidden > 0) more.textContent = `+${hidden}`;
    more.classList.toggle("gone", hidden === 0);
    more.style.maxWidth = hidden === 0 ? "0px" : `${widths.get(more)}px`;
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(run);
  };
  const ro = new ResizeObserver(schedule);
  if (row) ro.observe(row);
  // The panel changed its row layout (lib/rowlayout.ts): fold at once, so the move starts from the right chips.
  const panel = meta.closest<HTMLElement>(".rows");
  const relayout = () => run();
  panel?.addEventListener("tb-layout", relayout);
  schedule();
  return {
    update: schedule,
    destroy() {
      panel?.removeEventListener("tb-layout", relayout);
      ro.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
