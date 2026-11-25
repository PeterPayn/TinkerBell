import { mount } from "svelte";
import "../themes/dark.css";
import "../themes/light.css";
import { onDatabaseChanged } from "./lib/api";
import { initTheme } from "./lib/theme";
import Bar from "./Bar.svelte";

initTheme();
// Another database file was chosen: start this window over on it.
onDatabaseChanged(() => location.reload());
mount(Bar, { target: document.getElementById("app")! });
