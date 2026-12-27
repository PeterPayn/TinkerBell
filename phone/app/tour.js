// Swipe hint and welcome tour.
import { closeCompose } from "./composer.js";
import { $, els } from "./dom.js";
import { toast } from "./feedback.js";
import { closeDrawer } from "./menu.js";

// ---- swipe hint (P24): one short peek to both sides, once after install, again from Help
export function peekRow() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const li = els.list.querySelector("li:not(.done):not(.dropped)");
  if (!li) return false;
  const show = (cls, px) => {
    li.classList.remove("swipe-right", "swipe-left");
    li.classList.add("peeking", cls);
    li.style.transform = `translateX(${px}px)`;
  };
  show("swipe-right", 64);
  setTimeout(() => show("swipe-left", -64), 700);
  setTimeout(() => { li.classList.remove("swipe-right", "swipe-left"); li.style.transform = ""; }, 1400);
  setTimeout(() => li.classList.remove("peeking"), 1800);
  return true;
}
const TOUR = [
  { title: "Welcome to TinkerBell Pocket", text: "Faster than forgetting. Catch a to-do in seconds, here or on the PC." },
  { at: "#form", title: "Catch a thought", text: "Type a line and tap Add. #tag, +person and #due:fri work like on the PC. Press and hold the app icon for New task, Brief or Today. On Android, New task is also in Quick Settings Edit." },
  { at: "#c-badge", title: "Tags for new lines", text: "Tap the line box to pick tags, people and a due day. A tag you switch on stays on for every new line. This # counts them." },
  { at: "#list li, #empty", title: "Done or deleted", text: "Swipe right for Done, left for Delete. Tap any task to edit all its fields, snooze, repeat, hand off or send to a calendar.", peek: true },
  { at: "#menu-btn", title: "A brief moment", text: "After 5:00, Brief now? offers your daily cards. In the menu, Brief opens them any time. Swipe right for next, left to go back; answer once to plan a task. Keep reviews it for today. Done and Delete have Undo." },
  { at: ".pair", title: "Your PC, no cloud", text: "Send to PC and Get from PC move tasks by QR code. Optional Wi-Fi sync in Settings pairs by QR and exchanges linked tasks and files directly, encrypted. Turn it on on both devices." },
  { at: "#menu-btn", title: "Everything else", text: "Lists, tags, Settings, Help and About are in the menu. Help shows this tour again." },
];
let tourStep = 0;
function showTourStep() {
  const step = TOUR[tourStep];
  const spot = $("tour-spot");
  const card = $("tour-card");
  $("tour-title").textContent = step.title;
  $("tour-text").textContent = step.text;
  $("tour-logo").hidden = !!step.at;
  $("tour-next").textContent = tourStep === TOUR.length - 1 ? "Let's go" : "Next";
  $("tour-skip").hidden = tourStep === TOUR.length - 1;
  $("tour-dots").replaceChildren(...TOUR.map((_, i) => {
    const d = document.createElement("i");
    if (i === tourStep) d.className = "on";
    return d;
  }));
  const vh = window.innerHeight;
  const target = step.at && document.querySelector(step.at);
  if (!target) {
    spot.className = "tour-spot none";
    Object.assign(spot.style, { top: vh / 2 + "px", left: "50%", width: "0px", height: "0px" });
    card.style.top = Math.max(16, (vh - card.offsetHeight) / 2) + "px";
    return;
  }
  const r = target.getBoundingClientRect();
  const pad = 6;
  spot.className = "tour-spot";
  Object.assign(spot.style, { top: r.top - pad + "px", left: r.left - pad + "px", width: r.width + 2 * pad + "px", height: r.height + 2 * pad + "px" });
  const gap = 14;
  const below = r.top + r.height / 2 < vh / 2;
  card.style.top = (below ? Math.min(vh - card.offsetHeight - 16, r.bottom + pad + gap) : Math.max(16, r.top - pad - gap - card.offsetHeight)) + "px";
  if (step.peek) setTimeout(peekRow, 500);
}
export function startTour() {
  closeCompose();
  els.field.blur();
  closeDrawer();
  els.help.hidden = true;
  tourStep = 0;
  els.tour.hidden = false;
  showTourStep();
}
export function endTour() { els.tour.hidden = true; }

export function initTour() {
  // ---- welcome tour (P25): coach marks over the real controls, first start and again from Help
  els.tour = $("tour");
  $("tour-next").addEventListener("click", () => {
    if (tourStep >= TOUR.length - 1) return endTour();
    tourStep += 1;
    showTourStep();
  });
  $("tour-skip").addEventListener("click", endTour);
  window.addEventListener("resize", () => { if (!els.tour.hidden) showTourStep(); });
  $("help-tour").addEventListener("click", startTour);

  $("help-peek").addEventListener("click", () => {
    els.help.hidden = true;
    setTimeout(() => { if (!peekRow()) toast("Add a line first, then swipe it."); }, 350);
  });
}
