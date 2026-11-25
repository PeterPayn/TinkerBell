// The line under the current title bar tab. One element slides to the new tab: the edge that leads moves fast, the edge
// that trails follows more slowly, so the line stretches while it travels and settles to the new tab's width (the timings
// are in the theme: --motion-tab; the curves are in `.tb-ink`). Resizing or a font change moves it without animation.
export function tabInk(nav: HTMLElement, _key?: string) {
  const ink = nav.querySelector<HTMLElement>(".tb-ink");
  let left = -1;
  let frame = 0;

  function place(animate: boolean) {
    frame = 0;
    const on = nav.querySelector<HTMLElement>(".tb-btn.on");
    if (!ink || !on) return;
    const l = on.offsetLeft;
    const r = nav.clientWidth - (l + on.offsetWidth);
    ink.classList.toggle("still", !animate || left < 0);
    ink.classList.toggle("to-right", l > left);
    ink.classList.toggle("to-left", l < left);
    ink.style.setProperty("--l", `${l}px`);
    ink.style.setProperty("--r", `${r}px`);
    left = l;
  }

  const later = (animate: boolean) => {
    if (frame) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => place(animate));
  };
  const ro = new ResizeObserver(() => { left = -1; later(false); });
  ro.observe(nav);
  later(false);
  return { update: () => later(true), destroy() { ro.disconnect(); cancelAnimationFrame(frame); } };
}
