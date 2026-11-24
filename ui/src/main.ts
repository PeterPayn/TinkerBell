import { mount } from "svelte";
import "../themes/dark.css";
import "../themes/light.css";
import { onDatabaseChanged } from "./lib/api";
import { initTheme } from "./lib/theme";
import { loadUiState } from "./lib/uistate.svelte";
import Main from "./Main.svelte";

initTheme();
// Another database file was chosen: start this window over on it.
onDatabaseChanged(() => location.reload());
// The remembered screen state comes first, so sections do not flash open and then fold.
void loadUiState().then(() => mount(Main, { target: document.getElementById("app")! }));
