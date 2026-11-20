<script lang="ts">
  // The morning brief view in the main window.
  import { api, type Brief, type Row } from "./lib/api";
  import { dayKey, endOfDay, SOON_DAYS } from "../../phone/snooze.js";

  let { onopen }: { onopen: (id: number) => void } = $props();

  let brief = $state<Brief | null>(null);
  let error = $state("");

  async function load() {
    try {
      const now = await api.now();
      brief = await api.brief(endOfDay(now), endOfDay(now, SOON_DAYS));
      // Looking at the brief is doing it: Spark stops asking for today.
      await api.briefAnswer(dayKey(now), "yes").catch(() => {});
    } catch (e) {
      error = String(e);
    }
  }
  load();

  const day = (secs: number | null) =>
    secs === null ? "" : new Date(secs * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" });

  const sections = $derived(
    brief
      ? ([
          ["Due today and overdue", brief.due, true],
          [`Due in the next ${SOON_DAYS} days`, brief.soon, true],
          ["Sitting untouched", brief.untouched, false],
        ] as [string, Row[], boolean][])
      : [],
  );
</script>

<svelte:window onfocus={load} />

<section class="content brief" data-help="brief">
  <h2 class="brief-title">Morning brief</h2>
  {#if error}
    <p class="info">{error}</p>
  {:else if brief && sections.every(([, rows]) => rows.length === 0)}
    <p class="empty">Nothing needs you today.</p>
  {/if}
  {#each sections as [title, rows, dated] (title)}
    {#if rows.length}
      <h3 class="brief-h">{title}</h3>
      <ul class="rows brief-rows">
        {#each rows as r (r.id)}
          <li class="row">
            <button type="button" class="row-hit" onclick={() => onopen(r.id)}>
              <span class="dot {r.status}" title={r.status === "open" ? undefined : r.status}></span>
              <span class="text" class:blur={r.private}>{r.text}</span>
              <span class="meta">
                {#if r.handed_to}<span class="tag">→ {r.handed_to}</span>{/if}
                <span class="date">{dated ? day(r.follow_up_at) : day(r.modified_at)}</span>
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  {/each}
</section>
