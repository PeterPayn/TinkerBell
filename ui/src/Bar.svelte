<script lang="ts">
  import { api } from "./lib/api";

  // Placeholder from spike S0. Chunk C2 turns this into the real capture bar.
  let line = $state("");
  let info = $state("");
  let input: HTMLInputElement;

  api.status().then((s) => {
    const parts = [`Hotkey ${s.hotkey}: ${s.hotkey_ok ? "ok" : "NOT registered"}`];
    parts.push(`hidden from capture: ${s.hide_from_capture ? "on" : "off"}`);
    if (s.note) parts.push(s.note);
    info = parts.join(" · ");
  });

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Enter") {
      event.preventDefault();
      line = "";
    } else if (event.key === "Escape") {
      event.preventDefault();
      api.releaseFocus();
    }
  }
</script>

<!-- Whenever Spark gets focus (hotkey or click), the cursor goes into the line. -->
<svelte:window onfocus={() => input?.focus()} />

<div class="spark-root">
<div class="grip" data-tauri-drag-region></div>
<div class="fields">
  <!-- svelte-ignore a11y_autofocus -->
  <input
    id="line"
    type="text"
    autocomplete="off"
    spellcheck="false"
    placeholder="Type a thought, press Enter"
    autofocus
    bind:this={input}
    bind:value={line}
    {onkeydown}
  />
  <p id="info" class="info">{info}</p>
</div>
</div>
