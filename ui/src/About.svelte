<script lang="ts">
  import { onMount } from "svelte";
  import { api, call } from "./lib/api";
  import about from "./lib/about.generated.json";

  let schema = $state<number | null>(null);
  let dbPath = $state("");

  onMount(() => {
    call<number>("schema_version").then((v) => (schema = v)).catch(() => {});
    api.databaseInfo().then((i) => (dbPath = i.path)).catch(() => {});
  });
</script>

<section class="content settings" data-help="about">
  <h1 class="brief-title">About TinkerBell {about.version}</h1>
      <dl class="keys">
        <dt>Version</dt><dd>{about.version}</dd>
        <dt>Made by</dt><dd>PeterPain Studios - Gunther Berthold</dd>
        {#if schema !== null}<dt>Database format</dt><dd>Version {schema}</dd>{/if}
        {#if dbPath}<dt>Database file</dt><dd>{dbPath}</dd>{/if}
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
