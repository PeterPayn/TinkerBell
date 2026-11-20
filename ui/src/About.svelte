<script lang="ts">
  import { onMount } from "svelte";
  import { api, call } from "./lib/api";
  import about from "./lib/about.generated.json";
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
    <img class="about-logo" src={logo} alt="PeterPain Studios logo" />
    <h1 class="brief-title">About TinkerBell {about.version}</h1>
  </div>
      <dl class="keys">
        <dt>Version</dt><dd>{about.version}</dd>
        <dt>Made by</dt><dd>PeterPain Studios - Gunther Berthold</dd>
        {#if schema !== null}<dt>Database format</dt><dd>Version {schema}</dd>{/if}
        {#if dbPath}<dt>Database file</dt><dd>{dbPath}</dd>{/if}
        <dt>Built with AI</dt><dd>TinkerBell was written with the help of AI (Claude by Anthropic), directed and tested by Gunther.</dd>
        <dt>Support</dt>
        <dd>
          {#if PATREON_URL}<a href={PATREON_URL} target="_blank" rel="noopener noreferrer">Support TinkerBell on Patreon</a>{:else}<span class="muted">Patreon: coming soon</span>{/if}
        </dd>
        <dt>Your data</dt><dd>Stays on this computer, next to the exe. Nothing is sent anywhere.</dd>
      </dl>

      <h2 class="brief-h">Licences</h2>
      <p class="d-note">TinkerBell is built from these open source packages. The licence is named after each one.</p>
      <ul class="lic">
        {#each [...about.js, ...about.rust] as p (p.name + p.version)}
          <li><span>{p.name} {p.version}</span><span class="muted">{p.license}</span></li>
        {/each}
      </ul>
</section>
