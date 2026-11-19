<script lang="ts">
  // The due walk-through on the bar: one item at a time, three actions.
  import { api, type ReviewRow } from "./lib/api";
  import PileUps from "./PileUps.svelte";
  import { SNOOZE_CHOICES, fromInputDate, snoozeUntil, type SnoozeChoice } from "./lib/snooze";

  let { onclose, onchange }: { onclose: () => void; onchange: () => void } = $props();

  const WHY: Record<string, string> = {
    follow_up: "Follow-up is due",
    snooze_ended: "Snooze ended",
    stale: "Not touched for a while",
    inbox: "Still in the Inbox",
  };

  let items = $state<ReviewRow[]>([]);
  let pos = $state(0);
  let pushing = $state(false);
  let error = $state("");
  let item = $derived<ReviewRow | undefined>(items[pos]);

  async function load() {
    try {
      items = await api.review();
      if (items.length === 0) onclose();
      else pos = Math.min(pos, items.length - 1);
    } catch (e) {
      error = String(e);
    }
  }
  load();

  async function act(job: () => Promise<unknown>) {
    try {
      await job();
      pushing = false;
      await load();
      onchange();
    } catch (e) {
      error = String(e);
    }
  }

  const done = () => act(() => api.setStatus(item!.id, "done"));
  async function pushBack(choice: SnoozeChoice) {
    const until = snoozeUntil(choice, await api.now());
    act(() => api.updateEntry(item!.id, { snooze_until: until, snooze_never: choice === "never" }));
  }
  const pushDate = (value: string) =>
    value && act(() => api.updateEntry(item!.id, { snooze_until: fromInputDate(value), snooze_never: false }));

  async function doNow() {
    await api.gotoSet(`entry:${item!.id}`);
    await api.openMain();
    // The entry stays due until it is touched: move on to the next one.
    pos = items.length > 1 ? (pos + 1) % items.length : 0;
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && (e.preventDefault(), onclose())} />

<div class="due-card" role="region" aria-label="Due items">
  <PileUps {onchange} />
  {#if error}
    <p class="info">{error}</p>
  {:else if item}
    <div class="due-head">
      <span>{WHY[item.reason]}</span>
      <span>{pos + 1} of {items.length}</span>
    </div>
    <p class="due-text">{item.text}</p>
    {#if pushing}
      <div class="due-actions">
        {#each SNOOZE_CHOICES as c (c.id)}
          <button type="button" class="chip" onclick={() => pushBack(c.id)}>{c.label}</button>
        {/each}
        <input class="d-date" type="date" aria-label="Pick a date" onchange={(e) => pushDate(e.currentTarget.value)} />
        <button type="button" class="chip" onclick={() => (pushing = false)}>Back</button>
      </div>
    {:else}
      <div class="due-actions">
        <button type="button" class="chip on" onclick={done}>Done</button>
        <button type="button" class="chip" onclick={() => (pushing = true)}>Push back</button>
        <button type="button" class="chip" onclick={doNow}>Do now</button>
        <span class="spacer"></span>
        <button type="button" class="chip" onclick={onclose}>Close</button>
      </div>
    {/if}
  {/if}
</div>
