import { report, showError } from "./lib/guard";
import { mount } from "svelte";
import "../themes/dark.css";
import "../themes/light.css";
import { onDatabaseChanged } from "./lib/api";
import { initTheme } from "./lib/theme";
import Bar from "./Bar.svelte";

report("script started");
initTheme();
// Another database file was chosen: start this window over on it.
onDatabaseChanged(() => location.reload());
try {
  mount(Bar, { target: document.getElementById("app")! });
} catch (e) {
  showError(e);
}
report("mount returned");
setTimeout(() => {
  const app = document.getElementById("app");
  const r = app?.getBoundingClientRect();
  const bg = getComputedStyle(document.body).backgroundColor;
  report(`mounted: window ${window.innerWidth}x${window.innerHeight}, #app children ${app?.childElementCount ?? -1}, #app ${Math.round(r?.width ?? 0)}x${Math.round(r?.height ?? 0)}, body ${bg}, visibility ${document.visibilityState}`);
}, 1500);
