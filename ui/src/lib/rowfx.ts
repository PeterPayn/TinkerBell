// Row animations for the entry list (Done, Reopen, Restore, Delete). Each one plays on the row in the DOM
// and ends with the row invisible; the caller then makes the real change and the list closes the gap.
// Timings come from the theme: --motion-row (the row's own effect) and --motion-pop (tick and confetti), see lib/motion.ts.
// With reduced motion (--fade is 0) nothing plays and the change is instant.
import { ms, timing } from "./motion";

export type Fx = "done" | "reopen" | "restore" | "delete";

// Step times below are written at the default token values and scale with the theme (read once per play).
let row = (part: number) => part;
let pop = (part: number) => part;
const tone = (fx: Fx) => (fx === "delete" ? "var(--danger)" : "var(--done)");

const rowOf = (id: number) => document.querySelector<HTMLElement>(`.row[data-id="${id}"]`);
const motion = () => ms() > 0;
const wait = (t: number) => new Promise<void>((r) => setTimeout(r, t));
const finished = (a: Animation) => a.finished.then(() => undefined, () => undefined);

/** A tiny burst of confetti at a point. It lives on the page, so it outlasts the row. */
function confetti(x: number, y: number) {
  const colors = ["var(--done)", "var(--gold)", "var(--accent)", "var(--status-waiting)", "var(--ivory)"];
  for (let i = 0; i < 10; i++) {
    const bit = document.createElement("span");
    bit.className = "confetti";
    bit.style.cssText = `left:${x}px;top:${y}px;background:${colors[i % colors.length]}`;
    document.body.appendChild(bit);
    const angle = (Math.PI * 2 * i) / 10 + Math.random() * 0.5;
    const dist = 22 + Math.random() * 24;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - 14;
    const a = bit.animate(
      [
        { transform: "translate(0,0) rotate(0deg)", opacity: 1 },
        { transform: `translate(${dx}px,${dy}px) rotate(${Math.random() * 540 - 270}deg)`, opacity: 0.9, offset: 0.6 },
        { transform: `translate(${dx * 1.1}px,${dy + 26}px) rotate(${Math.random() * 720 - 360}deg)`, opacity: 0 },
      ],
      { duration: pop(560), easing: "cubic-bezier(.2,.7,.4,1)" },
    );
    void finished(a).then(() => bit.remove());
  }
}

/** The Done check mark (the same green ✓ as End of day) pops in at the left of the row. The row's select box fades out
 *  first and the mark takes its slot, so it never sits half in the box and looks like a missed tick. */
async function drawTick(li: HTMLElement) {
  const tick = document.createElement("span");
  tick.className = "fx-tick done-check";
  tick.setAttribute("aria-hidden", "true");
  tick.textContent = "✓";
  const cb = li.querySelector<HTMLElement>(".row-check");
  if (cb) {
    const c = cb.getBoundingClientRect();
    tick.style.left = `${c.left + c.width / 2 - li.getBoundingClientRect().left - 11}px`;
    await finished(cb.animate([{ opacity: getComputedStyle(cb).opacity }, { opacity: 0 }], { duration: row(80), easing: "ease-out", fill: "forwards" }));
  }
  li.appendChild(tick);
  await finished(tick.animate([{ transform: "scale(0)" }, { transform: "scale(1.4)", offset: 0.7 }, { transform: "scale(1)" }], { duration: pop(220), easing: "ease-out", fill: "forwards" }));
}

/** The tick pops in; the confetti follows as it lands. */
async function tickAndConfetti(li: HTMLElement) {
  const box = li.getBoundingClientRect();
  const tick = drawTick(li);
  await wait(row(80));
  confetti(box.left + box.width / 2, box.top + box.height / 2);
  await tick;
}

/** A soft green wash passes over the row from left to right, then the row fades away calmly (with a little confetti for Done). */
async function sweep(li: HTMLElement, fx: Fx) {
  li.classList.add("fx-green");
  const veil = document.createElement("div");
  veil.className = "fx-veil";
  veil.style.background = `linear-gradient(90deg, color-mix(in srgb, ${tone(fx)} 26%, transparent), color-mix(in srgb, ${tone(fx)} 16%, transparent))`;
  li.appendChild(veil);
  const veilAnim = veil.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], { duration: row(200), easing: "cubic-bezier(.3,.1,.2,1)", fill: "forwards" });
  const wash = finished(veilAnim);
  // The tick and the confetti play while the wash is still passing, so the row is resolved in one beat.
  const mark = fx === "done" ? tickAndConfetti(li) : Promise.resolve();
  await Promise.all([wash, mark]);
  await finished(
    li.animate(
      [
        { transform: "translateY(0) scale(1)", opacity: 1 },
        { transform: "translateY(-3px) scale(.985)", opacity: 0 },
      ],
      { duration: row(160), easing: "ease-out", fill: "forwards" },
    ),
  );
}

/** The whole row moves right into the trash can, which grows a little, then both vanish. */
async function intoTrash(li: HTMLElement) {
  li.classList.add("fx-red");
  const can = li.querySelector<HTMLElement>(".act.del");
  const box = li.getBoundingClientRect();
  const to = can?.getBoundingClientRect();
  const dx = to ? to.left + to.width / 2 - (box.left + box.width / 2) : box.width / 2;
  const swallow = li.animate(
    [
      { transform: "translateX(0) scale(1)", opacity: 1 },
      { transform: `translateX(${dx * 0.8}px) scale(.55)`, opacity: 0.75, offset: 0.75 },
      { transform: `translateX(${dx}px) scale(.12)`, opacity: 0 },
    ],
    { duration: row(300), easing: "cubic-bezier(.45,.05,.35,1)", fill: "forwards" },
  );
  const grow = can?.animate(
    [
      { transform: "scale(1)", opacity: 1 },
      { transform: "scale(1.15)", opacity: 1, offset: 0.7 },
      { transform: "scale(1.15)", opacity: 0 },
    ],
    { duration: row(340), easing: "ease-out", fill: "forwards" },
  );
  await Promise.all([finished(swallow), grow ? finished(grow) : Promise.resolve()]);
}

/** The gap closes: the row folds to nothing, so the rows below glide up before the row is really removed. */
async function collapse(li: HTMLElement) {
  const cs = getComputedStyle(li);
  li.style.overflow = "hidden";
  const from = {
    height: `${li.offsetHeight}px`,
    paddingTop: cs.paddingTop,
    paddingBottom: cs.paddingBottom,
    borderTopWidth: cs.borderTopWidth,
    borderBottomWidth: cs.borderBottomWidth,
    marginBottom: "0px",
  };
  const to = { height: "0px", paddingTop: "0px", paddingBottom: "0px", borderTopWidth: "0px", borderBottomWidth: "0px", marginBottom: `-${cs.rowGap === "normal" ? 0 : Number.parseFloat(li.parentElement ? getComputedStyle(li.parentElement).rowGap : "0") || 0}px` };
  await finished(li.animate([from, to], { duration: row(180), easing: "ease-in-out", fill: "forwards" }));
}

/** Plays the animation on each row, the starts staggered a little from the top. Resolves when all are done. */
export async function playRows(ids: number[], fx: Fx): Promise<void> {
  if (!motion()) return;
  row = timing("--motion-row", 380);
  pop = timing("--motion-pop", 560);
  const jobs = ids.map(async (id, i) => {
    await wait(row(i * 40));
    const li = rowOf(id);
    if (!li) return;
    // The other button slides back out while this one runs.
    li.classList.add(fx === "delete" ? "fx-delete" : "fx-pass");
    await (fx === "delete" ? intoTrash(li) : sweep(li, fx));
    await collapse(li);
  });
  await Promise.all(jobs);
}

/** Puts rows back after a failed change. */
export function resetRows(ids: number[]) {
  for (const id of ids) {
    const li = rowOf(id);
    if (!li) continue;
    li.getAnimations().forEach((a) => a.cancel());
    li.querySelectorAll(".act").forEach((b) => (b as HTMLElement).getAnimations().forEach((a) => a.cancel()));
    li.querySelector(".fx-veil")?.remove();
    li.querySelector(".fx-tick")?.remove();
    li.style.overflow = "";
    li.classList.remove("fx-green", "fx-red", "fx-delete", "fx-pass");
  }
}
