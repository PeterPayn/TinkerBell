<script lang="ts">
  import { onMount } from "svelte";
  import { api, type Celebrated } from "./lib/api";
  import { dayKey } from "../../phone/snooze.js";

  let { onclose }: { onclose: () => void } = $props();

  type Line = { item: Celebrated; heading: string | null };

  const COLORS = ["var(--gold)", "var(--vermilion)", "var(--status-done)", "var(--status-waiting)"];
  // Fixed pseudo-random bits: the same burst every time, no random calls in markup.
  const bits = Array.from({ length: 36 }, (_, i) => ({
    x: (i * 53) % 100,
    dx: ((i * 37) % 120) - 60,
    r: 180 + ((i * 71) % 540),
    d: ((i * 29) % 70) / 100,
    t: 1.6 + ((i * 13) % 12) / 10,
    c: COLORS[i % COLORS.length],
  }));

  let lines = $state<Line[]>([]);
  let shown = $state(0);
  let loaded = $state(false);
  let burst = $state(0);
  let failed = $state("");
  let close: HTMLButtonElement;
  let timer: ReturnType<typeof setInterval> | undefined;

  const total = $derived(lines.length);
  const finished = $derived(loaded && shown >= total);

  function label(secs: number, now: number): string {
    if (dayKey(secs) === dayKey(now)) return "Today";
    const y = new Date(now * 1000);
    y.setDate(y.getDate() - 1);
    if (dayKey(secs) === dayKey(Math.floor(y.getTime() / 1000))) return "Yesterday";
    return new Date(secs * 1000).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  }

  function showAll() {
    shown = total;
    stop();
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = undefined;
  }

  onMount(() => {
    close?.focus();
    (async () => {
      try {
        const [res, now] = await Promise.all([api.endOfDay(), api.now()]);
        let last = "";
        lines = res.items.map((item) => {
          const key = dayKey(item.closed_at);
          const heading = key === last ? null : label(item.closed_at, now);
          last = key;
          return { item, heading };
        });
      } catch (e) {
        failed = String(e);
      }
      loaded = true;
      if (total > 0) burst += 1;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduced || total === 0) {
        shown = total;
        return;
      }
      // About 3.5 seconds in total, however many there are: a long backlog reveals several items per tick.
      const ticks = Math.min(total, 116);
      const per = Math.ceil(total / ticks);
      const step = Math.min(160, Math.floor(3500 / ticks));
      timer = setInterval(() => {
        shown = Math.min(total, shown + per);
        if (shown >= total) {
          stop();
          if (total > 0) burst += 1;
        }
      }, step);
    })();
    return stop;
  });
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && (e.preventDefault(), onclose())} />

<div class="modal-back" role="presentation" onclick={onclose}>
  <div class="modal eod" data-help="eod" role="dialog" aria-modal="true" aria-label="End of day" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
    {#key burst}
      {#if burst > 0}
        <div class="eod-confetti" aria-hidden="true">
          {#each bits as b, i (i)}
            <span class="eod-bit" style="--x:{b.x}%;--dx:{b.dx}px;--r:{b.r}deg;--d:{b.d}s;--t:{b.t}s;--c:{b.c}"></span>
          {/each}
        </div>
      {/if}
    {/key}
    <header class="d-head">
      <span class="d-title">End of day</span>
      <button type="button" class="chip" bind:this={close} onclick={onclose}>Close</button>
    </header>
    <div class="modal-body">
      {#if failed}
        <p class="db-msg db-fail" role="alert">{failed}</p>
      {:else if loaded && total === 0}
        <p class="eod-count">Nothing new to celebrate</p>
        <p class="d-note">Finished entries show up here once. Mark something Done, then come back.</p>
      {:else if loaded}
        <p class="eod-count" role="status">{shown} of {total} done</p>
        <ul class="eod-list" onclick={showAll} onkeydown={() => {}} role="presentation">
          {#each lines.slice(0, shown) as l (l.item.id)}
            {#if l.heading}<li class="eod-day">{l.heading}</li>{/if}
            <li class="eod-item" class:eod-private={l.item.private}>
              <span class="eod-check" aria-hidden="true">✓</span>
              <span class="eod-text">{l.item.text}</span>
            </li>
          {/each}
        </ul>
        {#if finished}<p class="eod-done" role="status">{total === 1 ? "One thing finished." : `${total} things finished.`} Well done.</p>{/if}
      {/if}
    </div>
  </div>
</div>
