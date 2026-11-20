// Row animations for the entry list (Done, Reopen, Restore, Delete). Each one plays on the row in the DOM
// and ends with the row invisible; the caller then makes the real change and the list closes the gap.
// With reduced motion (--fade is 0) nothing plays and the change is instant.

export type Fx = "done" | "reopen" | "restore" | "delete";

const STAGGER = 70;
const tone = (fx: Fx) => (fx === "delete" ? "var(--danger)" : "var(--done)");

const rowOf = (id: number) => document.querySelector<HTMLElement>(`.row[data-id="${id}"]`);
const motion = () => (Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fade")) || 0) > 0;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const finished = (a: Animation) => a.finished.then(() => undefined, () => undefined);

/** A tiny burst of confetti at a point. It lives on the page, so it outlasts the row. */
function confetti(x: number, y: number) {
  const colors = ["var(--done)", "var(--gold)", "var(--accent)", "var(--status-waiting)", "#fff"];
  for (let i = 0; i < 14; i++) {
    const bit = document.createElement("span");
    bit.className = "confetti";
    bit.style.cssText = `left:${x}px;top:${y}px;background:${colors[i % colors.length]}`;
    document.body.appendChild(bit);
    const angle = (Math.PI * 2 * i) / 14 + Math.random() * 0.5;
    const dist = 34 + Math.random() * 38;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - 14;
    const a = bit.animate(
      [
        { transform: "translate(0,0) rotate(0deg)", opacity: 1 },
        { transform: `translate(${dx}px,${dy}px) rotate(${Math.random() * 540 - 270}deg)`, opacity: 0.9, offset: 0.6 },
        { transform: `translate(${dx * 1.1}px,${dy + 26}px) rotate(${Math.random() * 720 - 360}deg)`, opacity: 0 },
      ],
      { duration: 620, easing: "cubic-bezier(.2,.7,.4,1)" },
    );
    void finished(a).then(() => bit.remove());
  }
}

/** Green takes the row over from left to right, then it pops and vanishes (with confetti for Done). */
async function sweep(li: HTMLElement, fx: Fx) {
  li.classList.add("fx-green");
  const veil = document.createElement("div");
  veil.className = "fx-veil";
  veil.style.background = tone(fx);
  li.appendChild(veil);
  await finished(veil.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], { duration: 280, easing: "ease-in-out", fill: "forwards" }));
  const box = li.getBoundingClientRect();
  if (fx === "done") confetti(box.left + box.width / 2, box.top + box.height / 2);
  await finished(
    li.animate(
      [
        { transform: "scale(1)", opacity: 1 },
        { transform: "scale(1.04)", opacity: 1, offset: 0.4 },
        { transform: "scale(.9)", opacity: 0 },
      ],
      { duration: 220, easing: "ease-out", fill: "forwards" },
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
      { transform: `translateX(${dx * 0.9}px) scale(.35)`, opacity: 0.85, offset: 0.8 },
      { transform: `translateX(${dx}px) scale(.08)`, opacity: 0 },
    ],
    { duration: 380, easing: "cubic-bezier(.5,0,.8,.4)", fill: "forwards" },
  );
  const grow = can?.animate(
    [
      { transform: "scale(1)", opacity: 1 },
      { transform: "scale(1.3)", opacity: 1, offset: 0.7 },
      { transform: "scale(1.3)", opacity: 0 },
    ],
    { duration: 460, easing: "ease-out", fill: "forwards" },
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
  await finished(li.animate([from, to], { duration: 220, easing: "ease-in-out", fill: "forwards" }));
}

/** Plays the animation on each row, the starts staggered a little from the top. Resolves when all are done. */
export async function playRows(ids: number[], fx: Fx): Promise<void> {
  if (!motion()) return;
  const jobs = ids.map(async (id, i) => {
    await wait(i * STAGGER);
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
    li.style.overflow = "";
    li.classList.remove("fx-green", "fx-red", "fx-delete", "fx-pass");
  }
}
