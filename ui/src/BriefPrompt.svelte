<script lang="ts">
  import { slide } from "svelte/transition";
  import { ms } from "./lib/motion";
  // "Morning brief now?" on the first open of the day (requirements §7). It fills the card area:
  // a greeting, what is waiting, and three big buttons across the full width.
  import { api, type BriefAnswer } from "./lib/api";
  import { dayKey, endOfDay, SOON_DAYS } from "../../phone/snooze.js";

  let { onclose }: { onclose: () => void } = $props();

  let counts = $state<{ due: number; soon: number; untouched: number } | null>(null);
  api
    .now()
    .then((now) => api.brief(endOfDay(now), endOfDay(now, SOON_DAYS)))
    .then((b) => (counts = { due: b.due.length, soon: b.soon.length, untouched: b.untouched.length }))
    .catch(() => {});

  async function answer(a: BriefAnswer) {
    await api.briefAnswer(dayKey(await api.now()), a);
    if (a === "yes") {
      await api.gotoSet("brief");
      await api.openMain();
    }
    onclose();
  }
</script>

<div class="brief-card" transition:slide|global={{ duration: ms() }} data-help="brief" role="region" aria-label="Morning brief">
  <div class="bc-head">
    <p class="bc-title">Morning brief now?</p>
    <p class="bc-sub">
      <!-- The line keeps its height while the numbers load. -->
      {#if counts}
        <span><b>{counts.due}</b> due</span><span><b>{counts.soon}</b> soon</span><span><b>{counts.untouched}</b> untouched</span>
      {:else}&nbsp;{/if}
    </p>
  </div>
  <div class="bc-actions">
    <button type="button" class="bc-btn bc-yes" onclick={() => answer("yes")}>Yes, show it now</button>
    <button type="button" class="bc-btn" onclick={() => answer("snooze")}>Snooze</button>
    <button type="button" class="bc-btn" onclick={() => answer("not_today")}>Not today</button>
  </div>
</div>
