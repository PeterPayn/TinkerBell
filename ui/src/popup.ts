import { mount } from "svelte";
import "../themes/dark.css";
import "../themes/light.css";
import { initTheme } from "./lib/theme";
import Popup from "./Popup.svelte";

initTheme();
mount(Popup, { target: document.getElementById("app")! });
