import { mount } from "svelte";
import "../themes/dark.css";
import "../themes/light.css";
import { onDatabaseChanged } from "./lib/api";
import { initTheme } from "./lib/theme";
import Main from "./Main.svelte";

initTheme();
// Another database file was chosen: start this window over on it.
onDatabaseChanged(() => location.reload());
mount(Main, { target: document.getElementById("app")! });
