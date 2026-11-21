import { api } from "./api";

type Choice = "dark" | "light" | "system";

const KEY = "tinkerbell-theme";
const media = window.matchMedia("(prefers-color-scheme: light)");
let choice: Choice = "dark";

// Resolve System in each window; the persisted choice remains "system".
function apply() {
  document.documentElement.dataset.theme = choice === "system" ? (media.matches ? "light" : "dark") : choice;
}

function remember(value: Choice) {
  try {
    localStorage.setItem(KEY, value);
  } catch {
    // Storage can be unavailable; the next start just asks the shell again.
  }
}

/** Apply the saved skin at once (no flash), then confirm it with the shell. */
export async function initTheme() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "system" || saved === "dark") choice = saved;
  } catch {
    // Use the default.
  }
  apply();
  media.addEventListener("change", apply);
  try {
    choice = (await api.status()).theme ?? "dark";
    remember(choice);
    apply();
  } catch {
    // Keep what we have.
  }
}

/** Settings view: switch now. The other window follows through the storage event. */
export function setThemeChoice(value: Choice) {
  choice = value;
  remember(value);
  apply();
}

window.addEventListener("storage", (e) => {
  if (e.key === KEY && (e.newValue === "light" || e.newValue === "dark" || e.newValue === "system")) {
    choice = e.newValue;
    apply();
  }
});
