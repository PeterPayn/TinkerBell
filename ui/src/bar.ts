import { mount } from "svelte";
import "../themes/dark.css";
import "../themes/light.css";
import { api, onDatabaseChanged } from "./lib/api";
import { initTheme } from "./lib/theme";
import Bar from "./Bar.svelte";

// If Spark's page fails to draw, show the error in the window instead of an empty dark card.
function showError(what: unknown) {
  const text = what instanceof Error ? `${what.message}\n${what.stack ?? ""}` : String(what);
  const box = document.getElementById("app") ?? document.body;
  box.style.cssText = "display:block;padding:6px;color:#fff;background:#400;font:11px/1.3 monospace;white-space:pre-wrap;overflow:auto;height:100vh;user-select:text";
  box.textContent = `Spark failed to start:\n${text}`;
  // Also into data\tinkerbell.log, in case the window itself stays black.
  void api.logPageError("spark", text).catch(() => {});
}
window.addEventListener("error", (e) => showError(e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => showError(e.reason));

initTheme();
// Another database file was chosen: start this window over on it.
onDatabaseChanged(() => location.reload());
try {
  mount(Bar, { target: document.getElementById("app")! });
} catch (e) {
  showError(e);
}
