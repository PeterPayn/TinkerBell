// Transfer animations for the Phone screen. Generic chips fly; the real list stays put.
// The flight time comes from the theme (--motion-fly, see lib/motion.ts). With reduced motion (--fade is 0) nothing plays.
import { ms, timing } from "./motion";

const motion = () => ms() > 0;
const short = (t: string) => (t.length > 28 ? `${t.slice(0, 27)}…` : t);

function chip(text: string, box: DOMRect): HTMLElement {
  const el = document.createElement("div");
  el.className = "fx-chip";
  el.textContent = short(text);
  el.style.left = `${box.left}px`;
  el.style.top = `${box.top}px`;
  document.body.appendChild(el);
  return el;
}

const center = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/** To the phone: task chips lift from the left side, move toward the QR code and fade out. */
export function sendFx(texts: string[]) {
  if (!motion()) return;
  const fly = timing("--motion-fly", 900);
  const from = document.querySelector(".lists")?.getBoundingClientRect();
  const to = document.querySelector(".phone-stage .qr-view")?.getBoundingClientRect();
  if (!from || !to) return;
  const end = center(to);
  texts.slice(0, 8).forEach((text, i) => {
    const start = new DOMRect(from.left + 24, from.top + 120 + i * 34, 0, 0);
    const el = chip(text, start);
    const dx = end.x - start.x - 40;
    const dy = end.y - start.y - 12;
    const a = el.animate(
      [
        { transform: "translate(0,0) scale(1)", opacity: 0 },
        { transform: "translate(0,0) scale(1)", opacity: 1, offset: 0.15 },
        { transform: `translate(${dx * 0.7}px,${dy * 0.7}px) scale(.8)`, opacity: 1, offset: 0.7 },
        { transform: `translate(${dx}px,${dy}px) scale(.3)`, opacity: 0 },
      ],
      { duration: fly(900), delay: fly(i * 140), easing: "ease-in-out", fill: "both" },
    );
    a.finished.then(() => el.remove(), () => el.remove());
  });
}

/** From the phone: the received items materialize in the list (CSS), then copies fly to the FromPhone tag in the sidebar. */
export function receiveFx(items: HTMLElement[], tagName: string) {
  if (!motion()) return;
  const fly = timing("--motion-fly", 900);
  // The copies start once the items have materialized (CSS, 2.5 fades) and a beat more.
  const settled = ms() * 3.5;
  const tag = [...document.querySelectorAll<HTMLElement>(".lists .f-name")].find((b) => b.textContent?.includes(tagName));
  const aim = (tag ?? document.querySelector<HTMLElement>(".lists"))?.getBoundingClientRect();
  if (!aim) return;
  const end = center(aim);
  items.slice(0, 8).forEach((item, i) => {
    const box = item.getBoundingClientRect();
    const el = chip(item.textContent ?? "", box);
    const dx = end.x - box.left - 30;
    const dy = end.y - box.top - 10;
    const a = el.animate(
      [
        { transform: "translate(0,0) scale(1)", opacity: 0 },
        { transform: "translate(0,0) scale(1)", opacity: 1, offset: 0.1 },
        { transform: `translate(${dx * 0.6}px,${dy * 0.6}px) scale(.85)`, opacity: 1, offset: 0.6 },
        { transform: `translate(${dx}px,${dy}px) scale(.3)`, opacity: 0 },
      ],
      { duration: fly(900), delay: settled + fly(i * 140), easing: "ease-in-out", fill: "both" },
    );
    a.finished.then(() => el.remove(), () => el.remove());
  });
}
