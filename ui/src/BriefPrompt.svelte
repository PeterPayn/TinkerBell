<script lang="ts">
  import { slide } from "svelte/transition";
  import { ms } from "./lib/motion";
  // "Morning brief now?" on the first open of the day (requirements §7).
  import { api, type BriefAnswer } from "./lib/api";
  import { dayKey } from "./lib/snooze";

  let { onclose }: { onclose: () => void } = $props();

  async function answer(a: BriefAnswer) {
    await api.briefAnswer(dayKey(await api.now()), a);
    if (a === "yes") {
      await api.gotoSet("brief");
      await api.openMain();
    }
    onclose();
  }
</script>

<div class="due-card" transition:slide|global={{ duration: ms() }} data-help="brief" role="region" aria-label="Morning brief">
  <p class="due-text">Morning brief now?</p>
  <div class="due-actions">
    <button type="button" class="chip on" onclick={() => answer("yes")}>Yes now</button>
    <button type="button" class="chip" onclick={() => answer("not_today")}>Not today</button>
    <button type="button" class="chip" onclick={() => answer("snooze")}>Snooze</button>
  </div>
</div>
