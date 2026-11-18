<script lang="ts">
  import { onMount } from "svelte";
  import about from "./lib/about.generated.json";

  let { onclose }: { onclose: () => void } = $props();

  let close: HTMLButtonElement;

  onMount(() => close?.focus());
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && (e.preventDefault(), onclose())} />

<div class="modal-back" role="presentation" onclick={onclose}>
  <div class="modal" role="dialog" aria-modal="true" aria-label="About TinkerBell" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
    <header class="d-head">
      <span class="d-title">TinkerBell {about.version}</span>
      <button type="button" class="chip" bind:this={close} onclick={onclose}>Close</button>
    </header>
    <div class="modal-body">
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
