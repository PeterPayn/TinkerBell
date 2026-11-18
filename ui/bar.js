// Spike S0. Enter will save an entry in chunk C2; for now it only clears the line.
const { invoke } = window.__TAURI__.core;
const line = document.getElementById("line");
const info = document.getElementById("info");

// Whenever Spark gets focus (hotkey or click), the cursor goes into the line.
window.addEventListener("focus", () => line.focus());

line.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    line.value = "";
  } else if (event.key === "Escape") {
    event.preventDefault();
    invoke("release_focus");
  }
});

invoke("status").then((s) => {
  const parts = [`Hotkey ${s.hotkey}: ${s.hotkey_ok ? "ok" : "NOT registered"}`];
  parts.push(`hidden from capture: ${s.hide_from_capture ? "on" : "off"}`);
  if (s.note) parts.push(s.note);
  info.textContent = parts.join(" · ");
});
