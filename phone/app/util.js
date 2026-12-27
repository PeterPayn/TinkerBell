// Small helpers without page or state.
import { taskName } from "../compose.js";

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("");
export const clean = (t) => t.replace(/[\t\r\n]+/g, " ").trim();
export const plural = (n, w, many = w + "s") => `${n} ${n === 1 ? w : many}`;
export const brief = taskName; // a short name of a task for feedback toasts
