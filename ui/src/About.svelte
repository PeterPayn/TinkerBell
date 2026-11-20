<script lang="ts">
  import { onMount } from "svelte";
  import { slide } from "svelte/transition";
  import { api, call, openUrl } from "./lib/api";
  import { ms } from "./lib/motion";
  import about from "./lib/about.generated.json";
  import appLogo from "./assets/tinkerbell-large.png";
  import logo from "./assets/peterpain.png";
  import kofi from "./assets/kofi.png";

  const KOFI_URL = "https://ko-fi.com/peterpain";

  let schema = $state<number | null>(null);
  let dbPath = $state("");
  let filter = $state("");
  let copied = $state(false);

  const all = [...about.js, ...about.rust];
  const shown = $derived.by(() => {
    const q = filter.trim().toLowerCase();
    return q ? all.filter((p) => `${p.name} ${p.version} ${p.license}`.toLowerCase().includes(q)) : all;
  });

  onMount(() => {
    call<number>("schema_version").then((v) => (schema = v)).catch(() => {});
    api.databaseInfo().then((i) => (dbPath = i.path)).catch(() => {});
  });

  /** Copies the licences that are listed right now, one package per line. */
  async function copyList() {
    const text = shown.map((p) => `${p.name} ${p.version}\t${p.license}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      copied = false;
    }
  }
</script>

<section class="content settings" data-help="about">
  <div class="about-head">
    <h1 class="brief-title">About TinkerBell {about.version}</h1>
    <img class="about-app" src={appLogo} alt="TinkerBell logo" />
    <img class="about-logo" src={logo} alt="PeterPain Studios logo" />
    <div class="about-by"><span class="muted">Made by</span><strong>PeterPain Studios - Gunther Berthold</strong></div>
  </div>
      <dl class="keys">
        <dt>Version</dt><dd>{about.version}</dd>
        {#if schema !== null}<dt>Database format</dt><dd>Version {schema}</dd>{/if}
        {#if dbPath}<dt>Database file</dt><dd>{dbPath}</dd>{/if}
        <dt>Built with AI</dt><dd>TinkerBell was written with the help of AI directed and tested by PeterPain.</dd>
        <dt>Support</dt>
        <dd>
          If TinkerBell helps you, maybe you want to <a class="kofi-link" href={KOFI_URL} onclick={(e) => (e.preventDefault(), openUrl(KOFI_URL).catch(() => {}))}>chip in for a coffee for the developer <img class="kofi" src={kofi} alt="Ko-fi" /></a>?
        </dd>
      </dl>

      <details class="lic-box">
        <summary>Licences ({all.length} packages)</summary>
        <p class="d-note">TinkerBell is built from these open source packages. The licence is named after each one.</p>
        <div class="lic-tools">
          <input class="d-input lic-filter" type="search" placeholder="Filter licences" aria-label="Filter licences" bind:value={filter} />
          <span class="lic-count muted">{shown.length === all.length ? "" : `${shown.length} of ${all.length}`}</span>
          <button type="button" class="chip lic-copy" onclick={copyList} disabled={shown.length === 0}>{copied ? "Copied" : "Copy"}</button>
        </div>
        <ul class="lic">
          {#each shown as p (p.name + p.version)}
            <li transition:slide|local={{ duration: ms() }}><span>{p.name} {p.version}</span><span class="muted">{p.license}</span></li>
          {:else}
            <li class="muted">No licence matches.</li>
          {/each}
        </ul>
      </details>
</section>
