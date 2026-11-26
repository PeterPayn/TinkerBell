<script lang="ts">
  import { errorText } from "./lib/errors";
  import { onMount } from "svelte";
  import { api, type DbInfo } from "./lib/api";
  import { importFiles } from "./lib/drop";
  import Protection from "./Protection.svelte";

  let { onimported, backup = null }: { onimported: (message: string) => void; backup?: string | null } = $props();

  let info = $state<DbInfo | null>(null);
  let message = $state("");
  let failed = $state(false);
  let busy = $state(false);
  let picker: HTMLInputElement;

  onMount(() => {
    api.databaseInfo().then((i) => (info = i));
  });

  // Each action opens a file dialog. On success the app tells both windows to
  // reload, so there is nothing more to do here.
  async function run(action: () => Promise<{ changed: boolean; info: DbInfo }>) {
    busy = true;
    message = "";
    failed = false;
    try {
      const result = await action();
      info = result.info;
      if (result.changed) message = "Switched. Reloading…";
    } catch (e) {
      message = errorText(e);
      failed = true;
    } finally {
      busy = false;
    }
  }

  async function pickFiles() {
    const files = [...(picker.files ?? [])];
    picker.value = "";
    if (!files.length) return;
    message = await importFiles(files);
    failed = false;
    onimported(message);
  }

  async function exportAll() {
    failed = false;
    try {
      message = `Exported to ${await api.exportCsv()}`;
    } catch (e) {
      message = `Export failed: ${e}`;
      failed = true;
    }
  }
</script>

<div data-help="database">
      <h2 class="brief-h">Database file</h2>
      {#if info}
        <p class="db-path">{info.path}</p>
        <p class="d-note">Last backup: {backup ?? "none yet"}</p>
        <p class="d-note">
          {info.default ? "This is the standard place, next to the exe." : "Chosen by you. The exe remembers it."}
          {#if info.synced}<span class="db-warn"> Careful: this folder is synced by {info.synced}. Sync can damage a database file. A local folder is safer.</span>{/if}
          {#if info.stand_in}<strong class="db-warn"> {info.stand_in}</strong>{:else if info.read_only}<strong class="db-warn"> Read-only: this file is newer than this TinkerBell. Please update.</strong>{/if}
        </p>
      {/if}
      <div class="db-actions">
        <button type="button" class="chip" disabled={busy} onclick={() => api.databaseShowFolder().catch((e) => ((message = errorText(e)), (failed = true)))}>Show in folder</button>
        <button type="button" class="chip" disabled={busy} onclick={() => run(api.databaseOpen)}>Open another…</button>
        <button type="button" class="chip" disabled={busy} onclick={() => run(api.databaseCreate)}>Create new…</button>
        <button type="button" class="chip" disabled={busy || info?.read_only} onclick={() => run(api.databaseMove)}>Move to…</button>
      </div>
      <Protection />
      <h2 class="brief-h">Entries</h2>
      <div class="db-actions">
        <button type="button" class="chip" disabled={busy} title="Import a .txt or .csv file (or drop it on the window)" onclick={() => picker.click()}>Import…</button>
        <button type="button" class="chip" disabled={busy} title="Save all entries as CSV next to the exe" onclick={exportAll}>Export CSV</button>
        <input bind:this={picker} type="file" accept=".txt,.csv,.md" multiple hidden onchange={pickFiles} />
      </div>
      {#if message}<p class="db-msg" class:db-fail={failed} role="status">{message}</p>{/if}
      <h2 class="brief-h">What each one does</h2>
      <ul class="db-help">
        <li><strong>Open another</strong> uses a TinkerBell database that already exists. An older one is backed up and upgraded first.</li>
        <li><strong>Create new</strong> starts an empty database. Your current file stays as it is.</li>
        <li><strong>Move to</strong> copies this database, checks the copy, then switches to it. The old file stays where it was. Delete it yourself when you are happy.</li>
        <li><strong>Import</strong> adds the entries of a .txt or .csv file. <strong>Export CSV</strong> saves all entries next to the exe.</li>
        <li>Spark and TinkerBell always use the same file. Both reload after a switch.</li>
      </ul>
</div>
