<script lang="ts">
  import { onMount } from "svelte";
  import { errorText } from "./lib/errors";
  import { api } from "./lib/api";
  import { fileSummary } from "../../phone/syncfile.js";

  // Sync file (SY2): off until you give a file and a sync code. Both apps write the same file and read each other's part.
  let path = $state("");
  let code = $state("");
  let on = $state(false);
  let last = $state<number | null>(null);
  let message = $state("");
  let failed = $state(false);
  let busy = $state(false);

  onMount(async () => {
    const s = await api.syncFileGet();
    path = s.path;
    code = s.code;
    last = s.last;
    on = s.path !== "";
  });

  const when = (t: number | null) => (t ? new Date(t * 1000).toLocaleString() : "never");

  async function run(job: () => Promise<string>) {
    busy = true;
    message = "";
    failed = false;
    try {
      message = await job();
    } catch (e) {
      message = errorText(e);
      failed = true;
    } finally {
      busy = false;
    }
  }

  const turnOn = () =>
    run(async () => {
      await api.syncFileSet(path, code);
      on = path.trim() !== "";
      return on ? fileSummary(await api.syncFileRun()) : "Sync file is off.";
    }).then(async () => (last = (await api.syncFileGet()).last));
  const syncNow = () => run(async () => fileSummary(await api.syncFileRun())).then(async () => (last = (await api.syncFileGet()).last));
  const turnOff = () =>
    run(async () => {
      await api.syncFileSet("", "");
      path = code = "";
      on = false;
      return "Sync file is off. The file stays where it is.";
    });
</script>

<div data-help="sync-file">
<h2 class="brief-h">Sync file</h2>
<p class="d-note">Optional. Keep your tasks in step through one file, for example in a folder your cloud app syncs. Nothing is written until you turn it on.</p>
<div class="set-row">
  <span class="set-label">File<small>Full path, for example in your cloud folder.</small></span>
  <span class="set-field"><input type="text" bind:value={path} placeholder="C:\Cloud\tinkerbell-sync.json" aria-label="Sync file path" disabled={busy} /></span>
</div>
<div class="set-row">
  <span class="set-label">Sync code<small>The same on every device. It seals the file.</small></span>
  <span class="set-field"><input type="password" bind:value={code} autocomplete="off" aria-label="Sync code" disabled={busy} /></span>
</div>
<p class="d-note">
  {#if on}Last synced: {when(last)}.{:else}Off.{/if}
</p>
<div class="db-actions">
  <button type="button" class="chip" disabled={busy || !path.trim() || !code.trim()} onclick={turnOn}>{on ? "Save and sync" : "Turn on"}</button>
  {#if on}
    <button type="button" class="chip" disabled={busy} onclick={syncNow}>Sync now</button>
    <button type="button" class="chip" disabled={busy} onclick={turnOff}>Turn off</button>
  {/if}
</div>
{#if message}<p class={failed ? "d-note db-warn" : "d-note"} role={failed ? "alert" : "status"}>{message}</p>{/if}
</div>
