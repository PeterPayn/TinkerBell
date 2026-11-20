import { mount } from "svelte";
import "../themes/dark.css";
import "../themes/light.css";
import { initTheme } from "./lib/theme";
import Welcome from "./Welcome.svelte";

initTheme();
mount(Welcome, { target: document.getElementById("app")! });
