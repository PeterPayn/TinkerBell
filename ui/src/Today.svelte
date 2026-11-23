<script lang="ts">
  // The detail pane when no entry is open: its space is always reserved, so the list never
  // moves when an entry opens or closes. It shows what needs attention today.
  import { api, type Brief, type Row } from "./lib/api";
  import { endOfDay, shownWhen, SOON_DAYS } from "../../phone/snooze.js";

  let { onopen }: { onopen: (id: number) => void } = $props();

  let brief = $state<Brief | null>(null);
  let nowSecs = $state(Math.floor(Date.now() / 1000));
  let error = $state("");

  async function load() {
    try {
      const now = await api.now();
      nowSecs = now;
      brief = await api.brief(endOfDay(now), endOfDay(now, SOON_DAYS));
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

<aside class="detail today" aria-label="Today">
  <header class="d-head"><span class="d-title">Today</span></header>
  {#if error}
    <p class="info">{error}</p>
  {:else if brief && sections.every(([, rows]) => rows.length === 0)}
    <p class="empty">Nothing needs you today.</p>
  {:else if !brief}
    <p class="empty">&nbsp;</p>
  {/if}
  {#each sections as [title, rows, dated] (title)}
    {#if rows.length}
      <h3 class="brief-h">{title}</h3>
      <ul class="rows brief-rows" data-help="reminders">
        {#each rows.slice(0, 8) as r (r.id)}
          <li class="row">
            <button type="button" class="row-hit" onclick={() => onopen(r.id)}>
              <span class="dot {r.status}" title={r.status === "open" ? undefined : r.status}></span>
              <span class="text" class:blur={r.private}>{r.text}</span>
              <span class="meta"><span class="date">{dated ? day(shownWhen({ due: r.follow_up_at, snooze: r.snooze_until, never: r.snooze_never, modified: r.modified_at }, nowSecs)) : day(r.modified_at)}</span></span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  {/each}
</aside>
