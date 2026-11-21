import { mount } from "svelte";
import "../themes/dark.css";
import "../themes/light.css";
import { initTheme } from "./lib/theme";
import Unlock from "./Unlock.svelte";

initTheme();
mount(Unlock, { target: document.getElementById("app")! });
