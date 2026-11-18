import { mount } from "svelte";
import "../themes/dark.css";
import Bar from "./Bar.svelte";

mount(Bar, { target: document.getElementById("app")! });
