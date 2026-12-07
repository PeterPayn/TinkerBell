// Row chips (tags, people, hand-off) fold into a "+N" chip when the row runs out of room, and unfold again when
// it has more. The title keeps a minimum and shortens with an ellipsis; nothing may overdraw the row.
// The folding is a short transition (max-width, opacity), so the row never jumps.

const MIN_TITLE = 100;
const GAP = 6;
// The last chip that does not fit whole may shrink to this many letters plus an ellipsis, so free room is used.
const MIN_LETTERS = 5;
const ELLIPSIS = 8;

export function fitChips(meta: HTMLElement, _key?: string) {
  const row = meta.closest<HTMLElement>(".row-hit");
  const widths = new WeakMap<HTMLElement, number>();
  let frame = 0;
  let digitW = 7;

  function run() {
    frame = 0;
    if (!row) return;
    const chips = [...meta.querySelectorAll<HTMLElement>(".fit")];
    const more = meta.querySelector<HTMLElement>(".more");
    if (!more) return;
    // Natural widths are read while a chip is shown at full size, once.
    for (const c of chips) if (!widths.has(c) && !c.classList.contains("gone") && c.offsetWidth > 0) widths.set(c, Math.ceil(c.offsetWidth));
    // The "+N" chip grows by one digit's width per digit: measure "+9" and "+99" once.
    if (!widths.has(more)) {
      // The folded chip has no width: show it for one read, without its transition.
      const keep = { gone: more.classList.contains("gone"), max: more.style.maxWidth, tr: more.style.transition };
      more.style.transition = "none";
      more.classList.remove("gone");
      more.style.maxWidth = "none";
      more.textContent = "+9";
      const one = Math.ceil(more.offsetWidth) || 30;
      more.textContent = "+99";
      const wide = Math.ceil(more.offsetWidth) || one + 7;
      widths.set(more, one);
      digitW = Math.max(0, wide - one);
      more.classList.toggle("gone", keep.gone);
      more.style.maxWidth = keep.max;
      void more.offsetWidth;
      more.style.transition = keep.tr;
    }
    const moreFor = (n: number) => (widths.get(more) ?? 30) + (String(n).length - 1) * digitW + GAP;
    const cs = getComputedStyle(row);
    const inner = row.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const rowGap = parseFloat(cs.columnGap) || 10;
    const others = [...row.children].filter((c) => c !== meta && !c.classList.contains("text") && getComputedStyle(c).position !== "absolute" && (c as HTMLElement).offsetWidth > 0).reduce((n, c) => n + (c as HTMLElement).offsetWidth + rowGap, 0);
    const metaOthers = [...meta.children].filter((c) => !c.classList.contains("fit") && !c.classList.contains("more")).reduce((n, c) => n + (c as HTMLElement).offsetWidth + GAP, 0);
    // Two-row layout: the tags have the line above the title to themselves, so the title keeps no minimum here.
    const two = meta.closest<HTMLElement>(".rows")?.dataset.layout === "two";
    const avail = inner - others - metaOthers - (two ? 0 : MIN_TITLE);
    const sized = chips.filter((c) => widths.has(c));
    // Who gets room first: about 2 tags to 1 person, in doubt for the tags; the hand-off comes before the first
    // person. The row keeps its own order on screen.
    const tags = sized.filter((c) => c.dataset.help !== "handoff" && !c.classList.contains("person"));
    const hand = sized.filter((c) => c.dataset.help === "handoff");
    const people = sized.filter((c) => c.dataset.help !== "handoff" && c.classList.contains("person"));
    const order: { c: HTMLElement }[] = [];
    for (let t = 0, p = 0; t < tags.length || p < people.length; ) {
      for (let k = 0; k < 2 && t < tags.length; k++) order.push({ c: tags[t++] });
      if (p === 0) hand.forEach((c) => order.push({ c }));
      if (p < people.length) order.push({ c: people[p++] });
      else if (t >= tags.length) break;
    }
    if (!order.some((o) => hand.includes(o.c))) hand.forEach((c) => order.push({ c }));
    const limit = new Map<HTMLElement, number>(); // visible chips and their max width
    let used = 0;
    for (let k = 0; k < order.length; k++) {
      const c = order[k].c;
      const w = widths.get(c) ?? 0;
      const rest = order.length - (k + 1);
      if (used + w + GAP + (rest > 0 ? moreFor(rest) : 0) <= avail) {
        limit.set(c, w);
        used += w + GAP;
        continue;
      }
      // Not whole: shrink it to the room left (after "+N"), when that shows at least MIN_LETTERS letters.
      const after = order.length - k - 1;
      const room = avail - used - GAP - (after > 0 ? moreFor(after) : 0);
      const text = (c.textContent ?? "").length;
      const pad = parseFloat(getComputedStyle(c).paddingLeft) + parseFloat(getComputedStyle(c).paddingRight) + 2;
      const minW = text <= MIN_LETTERS ? w : Math.ceil(pad + (w - pad) * (MIN_LETTERS / text) + ELLIPSIS);
      if (text > MIN_LETTERS && room >= minW && room < w) limit.set(c, Math.floor(room));
      break;
    }
    sized.forEach((c) => {
      const max = limit.get(c);
      c.classList.toggle("gone", max === undefined);
      c.style.maxWidth = max === undefined ? "0px" : `${max}px`;
    });
    const hidden = sized.length - limit.size;
    if (hidden > 0) more.textContent = `+${hidden}`;
    more.classList.toggle("gone", hidden === 0);
    more.style.maxWidth = hidden === 0 ? "0px" : `${(widths.get(more) ?? 30) + (String(hidden).length - 1) * digitW}px`;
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
