<script lang="ts">
  import { onMount } from "svelte";
  import { slide } from "svelte/transition";
  import { api, call, openUrl, type UpdateNudge } from "./lib/api";
  import { ms } from "./lib/motion";
  import about from "./lib/about.generated.json";
  import appLogo from "./assets/tinkerbell-large.png";
  import logo from "./assets/peterpain.png";
  import kofiLogo from "./assets/kofi-logo-96.png";

  const RELEASES_URL = "https://github.com/PeterPayn/TinkerBell/releases";
  const KOFI_URL = "https://ko-fi.com/peterpain";
  /** Switches the Ko-fi link off. */
  const SHOW_KOFI = true;
  let kofiFailed = $state(false);

  /** Opens the support page in the browser; says so if that fails. */
  async function openKofi() {
    kofiFailed = false;
    try {
      await openUrl(KOFI_URL);
    } catch {
      kofiFailed = true;
    }
  }

  // Offline update nudge: Main loads it (the About button shows the dot), "Got it" clears it.
  let { nudge = null, ondismiss = () => {} }: { nudge?: UpdateNudge | null; ondismiss?: () => void } = $props();
  const builtText = $derived(
    nudge?.built ? new Date(`${nudge.built}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "",
  );

  let schema = $state<number | null>(null);
  let dbPath = $state("");
  let filter = $state("");
  let copied = $state(false);
  let pathCopied = $state(false);
  let licOpen = $state(false);

  const all = [...about.js, ...about.rust];
  const shown = $derived.by(() => {
    const q = filter.trim().toLowerCase();
    return q ? all.filter((p) => `${p.name} ${p.version} ${p.license}`.toLowerCase().includes(q)) : all;
  });

  onMount(() => {
    call<number>("schema_version").then((v) => (schema = v)).catch(() => {});
    api.databaseInfo().then((i) => (dbPath = i.path)).catch(() => {});
  });

  /** Copies the database path. */
  async function copyPath() {
    try {
      await navigator.clipboard.writeText(dbPath);
      pathCopied = true;
      setTimeout(() => (pathCopied = false), 1500);
    } catch {
      pathCopied = false;
    }
  }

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

<section class="content settings about" data-help="about">
  <h1 class="ab-kicker">About</h1>
  <div class="ab-head">
    <div class="ab-app">
      <span class="theme-mark mark-84" data-tauri-drag-region><img class="ab-app-logo w-logo" src={appLogo} alt="TinkerBell logo" /></span>
      <div>
        <div class="ab-name"><h2>TinkerBell</h2></div>
        <p class="ab-tag">Faster than forgetting.</p>
      </div>
    </div>
    <div class="ab-maker">
      <img class="ab-maker-logo w-logo" src={logo} alt="PeterPain Studios logo" />
      <div class="ab-by"><span class="muted">Made by</span><strong>PeterPain Studios</strong></div>
    </div>
  </div>

  <div class="ab-main">
    <div class="ab-details">
      <h3>Application details</h3>
      <dl class="ab-rows">
        <dt>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12.5V4h8.5L21 13.5 13.5 21 3 12.5Z"/><circle cx="7.5" cy="8.5" r="1.2"/></svg>
          Version
        </dt>
        <dd>{about.version}{#if builtText}<span class="muted"> · built {builtText}</span>{/if}</dd>
        <dt>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/></svg>
          Updates
        </dt>
        <dd>
          {#if nudge?.show}
            <span class="ab-nudge">
              <span>A newer version is probably out. Check the public prereleases.</span>
              <button type="button" class="chip" onclick={ondismiss}>Got it</button>
            </span>
          {/if}
          <a href={RELEASES_URL} onclick={(e) => (e.preventDefault(), openUrl(RELEASES_URL).catch(() => {}))}>Public prerelease downloads</a>
        </dd>
        {#if schema !== null}
          <dt>
            <svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v13c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8v-13M4.5 12c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8"/></svg>
            Database format
          </dt>
          <dd>Version {schema}</dd>
        {/if}
        {#if dbPath}
          <dt>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v4h4"/></svg>
            Database file
          </dt>
          <dd>
            <span class="ab-path">
              <code title={dbPath}>{dbPath}</code>
              <button type="button" class="ab-copy" onclick={copyPath} aria-label={pathCopied ? "Copied" : "Copy database path"} title={pathCopied ? "Copied" : "Copy"}>
                {#if pathCopied}
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
                {:else}
                  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h4"/></svg>
                {/if}
              </button>
            </span>
          </dd>
        {/if}
        <dt>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.2 6.3L21 12l-6.8 2.7L12 21l-2.2-6.3L3 12l6.8-2.7L12 3Z"/></svg>
          Built with AI
        </dt>
        <dd>Written with AI assistance. Directed and tested by PeterPain.</dd>
      </dl>
    </div>

    {#if SHOW_KOFI}
      <aside class="ab-support">
        <a class="ab-coffee" href={KOFI_URL} onclick={(e) => (e.preventDefault(), openKofi())}>
          <img src={kofiLogo} width="28" height="28" alt="" />
          <span>Want to chip in for a coffee?</span>
        </a>
        {#if kofiFailed}<p class="muted" role="status">Could not open the browser. The address is {KOFI_URL}</p>{/if}
      </aside>
    {/if}
  </div>

  <!-- A div, not <details>: the open box must be a flex column so the list alone takes the leftover height and scrolls. -->
  <div class="lic-box" class:open={licOpen}>
    <button type="button" class="lic-head" aria-expanded={licOpen} onclick={() => (licOpen = !licOpen)}>
      <svg class="ab-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>
      Third-party licences <span class="ab-pill">{all.length} packages</span>
    </button>
    {#if licOpen}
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
    {/if}
  </div>
</section>
