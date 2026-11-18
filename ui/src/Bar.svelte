<script lang="ts">
  import { api, type Entry } from "./lib/api";

  let line = $state("");
  let info = $state("");
  let input: HTMLInputElement;

  // Sticky state for the next entry. The chips that fill it come in chunk C3.
  let tagIds = $state<number[]>([]);
  let priv = $state(false);

  // Up-arrow walk through the newest entries. `at` -1 means not walking.
  let recent: Entry[] = [];
  let at = $state(-1);
  let draft = "";
  let walk: Promise<void> = Promise.resolve();
  let editing = $derived(at >= 0);

  // The saved-text ghost that fades out above the line. `saves` restarts it.
  let ghost = $state("");
  let saves = $state(0);
  let ghostTimer: ReturnType<typeof setTimeout>;

  api.status().then((s) => {
    const parts = [`Hotkey ${s.hotkey}: ${s.hotkey_ok ? "ok" : "NOT registered"}`];
    parts.push(`hidden from capture: ${s.hide_from_capture ? "on" : "off"}`);
    if (s.note) parts.push(s.note);
    info = parts.join(" · ");
  });

  function show(text: string) {
    ghost = text;
    saves += 1;
    clearTimeout(ghostTimer);
    ghostTimer = setTimeout(() => (ghost = ""), 450);
  }

  function stopWalking() {
    at = -1;
    recent = [];
    draft = "";
  }

  async function save() {
    const text = line.trim();
    if (!text) return; // empty Enter does nothing
    const id = editing ? recent[at].id : null;
    const walkState = { recent, at, draft };
    // The line clears at once, so the next thought can be typed right away.
    line = "";
    if (id !== null) stopWalking();
    try {
      if (id !== null) await api.updateEntryText(id, text);
      else await api.createEntry(text, tagIds, priv);
      show(text);
    } catch (e) {
      if (line === "") {
        // Nothing is lost when a save fails: the text and the edit link come back.
        line = text;
        ({ recent, at, draft } = walkState);
      }
      info = e instanceof Error ? e.message : String(e);
    }
  }

  async function older() {
    if (!editing) {
      recent = await api.recentEntries();
      if (recent.length === 0) return;
      draft = line;
      at = 0;
    } else if (at < recent.length - 1) {
      at += 1;
    } else {
      return;
    }
    line = recent[at].text; // unsaved changes to the previous one are dropped
  }

  function newer() {
    if (!editing) return;
    if (at > 0) {
      at -= 1;
      line = recent[at].text;
    } else {
      line = draft;
      stopWalking();
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Enter") {
      event.preventDefault();
      save();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      walk = walk.then(older); // queued, so fast key repeat never loses a step
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      walk = walk.then(newer);
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (line !== "" || editing) {
        line = ""; // an edit that was not saved is dropped
        stopWalking();
      } else {
        api.releaseFocus();
      }
    }
  }
</script>

<!-- Whenever Spark gets focus (hotkey or click), the cursor goes into the line. -->
<svelte:window onfocus={() => input?.focus()} />

<div class="spark-root">
<div class="grip" data-tauri-drag-region></div>
<div class="fields">
  <div class="line-wrap">
    <!-- svelte-ignore a11y_autofocus -->
    <input
      id="line"
      class:editing
      class:saving={ghost !== ""}
      type="text"
      autocomplete="off"
      spellcheck="false"
      placeholder="Type a thought, press Enter"
      autofocus
      bind:this={input}
      bind:value={line}
      {onkeydown}
    />
    {#key saves}
      {#if ghost}<span class="ghost">{ghost}</span>{/if}
    {/key}
  </div>
  <p id="info" class="info">{info}</p>
</div>
</div>
