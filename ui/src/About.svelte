<script lang="ts">
  import { onMount } from "svelte";
  import { api, call } from "./lib/api";
  import about from "./lib/about.generated.json";

  let { onclose }: { onclose: () => void } = $props();

  let close: HTMLButtonElement;

  let schema = $state<number | null>(null);
  let dbPath = $state("");

  onMount(() => {
    close?.focus();
    call<number>("schema_version").then((v) => (schema = v)).catch(() => {});
    api.databaseInfo().then((i) => (dbPath = i.path)).catch(() => {});
  });
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && (e.preventDefault(), onclose())} />

<div class="modal-back" role="presentation" onclick={onclose}>
  <div class="modal" role="dialog" aria-modal="true" aria-label="About TinkerBell" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
    <header class="d-head">
      <span class="d-title">TinkerBell {about.version}</span>
      <button type="button" class="chip" bind:this={close} onclick={onclose}>Close</button>
    </header>
    <div class="modal-body">
      <h2 class="brief-h">About</h2>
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
    </div>
  </div>
</div>
