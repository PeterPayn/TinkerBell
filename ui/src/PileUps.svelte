<script lang="ts">
  import { errorText } from "./lib/errors";
  // The pause question for repeating entries with two open copies. Never blocks;
  // ignoring it keeps the schedule running.
  import { onMount } from "svelte";
  import { api, type PileUp } from "./lib/api";

  let { onchange }: { onchange?: () => void } = $props();

  let ups = $state<PileUp[]>([]);
  let error = $state("");

  async function load() {
    try {
      ups = await api.pileUps();
    } catch (e) {
      error = errorText(e);
    }
  }
  onMount(load);

  async function answer(u: PileUp, pause: boolean) {
    try {
      await api.setSchedulePaused(u.schedule_id, pause);
      await load();
      onchange?.();
    } catch (e) {
      error = errorText(e);
    }
  }
</script>

{#each ups as u (u.schedule_id)}
  <div class="pileup" role="group" aria-label="Schedule check">
    <span class="pileup-text"><strong>{u.text}</strong> has {u.open} open copies. Pause this schedule?</span>
    <button type="button" class="chip" onclick={() => answer(u, true)}>Pause</button>
    <button type="button" class="chip" onclick={() => answer(u, false)}>Keep going</button>
  </div>
{/each}
{#if error}<p class="info">{error}</p>{/if}
