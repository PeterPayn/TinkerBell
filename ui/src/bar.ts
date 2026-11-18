import { mount } from "svelte";
import "../themes/dark.css";
import "../themes/light.css";
import { initTheme } from "./lib/theme";
import Bar from "./Bar.svelte";

initTheme();
mount(Bar, { target: document.getElementById("app")! });
