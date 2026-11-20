<script lang="ts">
  import { onMount } from "svelte";
  import { api, call } from "./lib/api";
  import about from "./lib/about.generated.json";
  import appLogo from "./assets/tinkerbell-large.png";
  import logo from "./assets/peterpain.png";

  // Set this when the Patreon page exists. Empty shows "coming soon".
  const PATREON_URL = "";

  let schema = $state<number | null>(null);
  let dbPath = $state("");

  onMount(() => {
    call<number>("schema_version").then((v) => (schema = v)).catch(() => {});
    api.databaseInfo().then((i) => (dbPath = i.path)).catch(() => {});
  });
</script>

<section class="content settings" data-help="about">
  <div class="about-head">
    <img class="about-app" src={appLogo} alt="TinkerBell logo" />
    <h1 class="brief-title">About TinkerBell {about.version}</h1>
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
          {#if PATREON_URL}<a href={PATREON_URL} target="_blank" rel="noopener noreferrer">Support TinkerBell on Patreon</a>{:else}<span class="muted">Patreon: coming soon</span>{/if}
        </dd>
      </dl>

      <details class="lic-box">
        <summary>Licences ({about.js.length + about.rust.length} packages)</summary>
        <p class="d-note">TinkerBell is built from these open source packages. The licence is named after each one.</p>
        <ul class="lic">
          {#each [...about.js, ...about.rust] as p (p.name + p.version)}
            <li><span>{p.name} {p.version}</span><span class="muted">{p.license}</span></li>
          {/each}
        </ul>
      </details>
</section>
