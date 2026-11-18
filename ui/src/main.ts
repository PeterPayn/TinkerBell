import { mount } from "svelte";
import "../themes/dark.css";
import Main from "./Main.svelte";

mount(Main, { target: document.getElementById("app")! });
