<script lang="ts">
  import { onDestroy } from "svelte";
  import { attachments, hasShell, type Attachment } from "./lib/api";
  import { errorText } from "./lib/errors";
  import Modal from "./Modal.svelte";
  import { fold } from "./lib/fold";

  let { id, locked, onchange, onundo }: {
    id: number; locked: boolean; onchange: () => void;
    onundo?: (label: string, run: () => Promise<void>) => void;
  } = $props();
  let rows = $state<Attachment[]>([]);
  let error = $state("");
  let note = $state("");
  let busy = $state(false);
  let preview = $state("");
  let previewName = $state("");
  let previewOpen = $state(false);
  let previewBusy = $state(false);
  let opened = $state<{ token: string; action: string } | null>(null);
  let request = 0;
  let previewRequest = 0;
  let alive = true;
  let area: HTMLElement;
  const size = (n: number) => n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`;

  async function load() {
    const mine = ++request;
    try { const next = await attachments.list(id); if (alive && mine === request && !locked) rows = next; }
    catch (e) { if (alive && mine === request) error = errorText(e); }
  }
  function closePreview() {
    previewRequest++;
    if (preview) URL.revokeObjectURL(preview);
    preview = ""; previewName = ""; previewOpen = false;
  }
  $effect(() => {
    if (locked) { request++; rows = []; closePreview(); }
    else void load();
  });
  onDestroy(() => { alive = false; request++; closePreview(); });

  async function changed(added: Attachment[]) {
    onchange();
    if (!alive) return;
    await load();
    note = added.some((a) => a.size > 25 * 1024 * 1024)
      ? "Attached. Files above 25 MB can take longer to open or copy."
      : added.length ? `Attached ${added.length} ${added.length === 1 ? "file" : "files"}.` : "";
  }
  async function pick() {
    if (busy || locked) return;
    busy = true; error = "";
    try { await changed(await attachments.pick(id)); }
    catch (e) { if (alive) error = errorText(e); }
    finally { busy = false; }
  }
  async function addFiles(files: File[]) {
    if (busy || locked || !files.length) return;
    busy = true; error = "";
    const added: Attachment[] = [];
    try {
      for (const file of files) {
        note = `Attaching ${file.size > 25 * 1024 * 1024 ? "large file: " : ""}${file.name}…`;
        added.push(await attachments.add(id, file));
      }
      await changed(added);
    } catch (e) {
      onchange(); await load();
      if (alive) { error = `${errorText(e)} ${added.length ? `${added.length} earlier files were attached.` : "The original files are unchanged."}`; note = ""; }
    } finally { busy = false; }
  }
  function paste(e: ClipboardEvent) {
    // Leave ordinary text paste to the editor. A task-panel paste accepts images only.
    if (!(e.target instanceof Element) || !e.target.closest(".detail") || area?.closest(".detail") !== e.target.closest(".detail") || locked || busy || !hasShell()) return;
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
    if (files.length) { e.preventDefault(); void addFiles(files); }
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    if (!locked && hasShell()) void addFiles([...(e.dataTransfer?.files ?? [])]);
  }
  async function showPreview(a: Attachment) {
    if (locked) return;
    closePreview();
    const mine = ++previewRequest;
    previewName = a.name; previewOpen = true; previewBusy = true; error = "";
    try {
      const bytes = await attachments.preview(a.uid);
      if (alive && mine === previewRequest && !locked) preview = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
    } catch (e) { if (alive && mine === previewRequest) { closePreview(); error = errorText(e); } }
    finally { if (mine === previewRequest) previewBusy = false; }
  }
  async function open(a: Attachment, action: "open" | "open_with" | "share") {
    if (locked || busy || opened) return;
    busy = true; error = "";
    try { opened = { token: await attachments.open(a.uid, action), action }; }
    catch (e) { error = errorText(e); }
    finally { busy = false; }
  }
  async function closeOpened() {
    if (!opened) return;
    try { await attachments.close(opened.token); opened = null; }
    catch (e) { error = errorText(e); }
  }
  async function remove(a: Attachment) {
    if (locked || busy) return;
    busy = true; error = "";
    const task = id;
    try {
      await attachments.remove(a.uid); onchange(); await load();
      onundo?.(`Removed attachment “${a.name}”.`, async () => {
        await attachments.restore(a.uid); onchange(); if (alive && id === task) await load();
      });
    } catch (e) { error = errorText(e); }
    finally { busy = false; }
  }
</script>

<svelte:window onpaste={paste} />
<!-- svelte-ignore a11y_no_noninteractive_element_interactions (drop supplements the keyboard-accessible Add files button) -->
<section bind:this={area} class="attachments" aria-label="Attachments" ondragover={(e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); }} ondrop={drop}>
  <div class="attachment-head">
    <span class="d-label">Attachments{rows.length ? ` (${rows.length})` : ""}</span>
    <button type="button" class="chip" disabled={locked || busy || !hasShell()} onclick={pick}>{busy ? "Attaching…" : "Add files"}</button>
  </div>
  <p class="d-note">{locked ? "Reveal this private task to see its files." : hasShell() ? "Drop files here or paste a screenshot in this task. Files are copied into TinkerBell’s data folder." : "File controls are available in the desktop app."}</p>
  <ul class="attachment-list">
    {#each rows as a (a.uid)}
      <li transition:fold>
        <span class="attachment-name" title={a.name}>{a.name}</span>
        <span class="d-note">{size(a.size)}{a.size > 25 * 1024 * 1024 ? " · large file" : ""}</span>
        <div class="chips">
          <button type="button" class="chip" disabled={locked || busy || !!opened} onclick={() => open(a, "open")}>Open</button>
          <button type="button" class="chip" disabled={locked || busy || !!opened} onclick={() => open(a, "open_with")}>Open with…</button>
          <button type="button" class="chip" disabled={locked || busy || !!opened} onclick={() => open(a, "share")}>Share…</button>
          {#if a.media_type.startsWith("image/")}<button type="button" class="chip" disabled={locked || busy} onclick={() => showPreview(a)}>Preview</button>{/if}
          <button type="button" class="chip" disabled={locked || busy} onclick={() => remove(a)}>Remove</button>
        </div>
      </li>
    {/each}
  </ul>
  <p class="attachment-message d-note" role="status">{note}</p>
  {#if error}<p class="info" role="alert" transition:fold>{error} <button type="button" class="chip" onclick={() => error = ""}>Dismiss</button></p>{/if}
</section>

{#if previewOpen && !locked}
  <Modal label="Image preview" onclose={closePreview}>
    <h2>{previewName}</h2>
    <div class="attachment-preview">{#if preview}<img src={preview} alt={previewName} />{:else if previewBusy}<p role="status">Preparing preview…</p>{/if}</div>
    <button type="button" class="chip" onclick={closePreview}>Close</button>
  </Modal>
{/if}
{#if opened}
  <Modal label="File opened outside TinkerBell" onclose={() => void closeOpened()}>
    <h2>{opened.action === "share" ? "Share this file" : opened.action === "open_with" ? "Choose an app" : "File opened"}</h2>
    <p>{opened.action === "share" ? "In the file manager, right-click the file and choose Share (or send it with your preferred app)." : opened.action === "open_with" ? "Choose an app in the system dialog. If the file manager opens instead, right-click the file and choose Open with. Finish in that app, close the file, then choose Done here." : "Finish in the other app, then close the file and choose Done here."}</p>
    <p class="d-note">TinkerBell opened a temporary copy. Changes in the other app do not replace the attachment. Done removes that copy; quitting TinkerBell also clears it.</p>
    {#if error}<p role="alert">{error}</p>{/if}
    <button type="button" class="chip on" onclick={() => void closeOpened()}>Done</button>
  </Modal>
{/if}
