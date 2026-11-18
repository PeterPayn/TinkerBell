import { mount } from "svelte";
import "../themes/dark.css";
import "../themes/light.css";
import { initTheme } from "./lib/theme";
import Main from "./Main.svelte";

initTheme();
mount(Main, { target: document.getElementById("app")! });
