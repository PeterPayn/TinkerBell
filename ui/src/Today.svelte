<script lang="ts">
  import { errorText } from "./lib/errors";
  // The detail pane when no entry is open: its space is always reserved, so the list never
  // moves when an entry opens or closes. It shows what needs attention today.
  import { api, type Brief, type Row } from "./lib/api";
  import { dueLabel, endOfDay, shownWhen, SOON_DAYS } from "../../phone/snooze.js";
  import { fitChips } from "./lib/fitchips";
  import { hoverSweep } from "./lib/hoversweep";
  import { fade, slide } from "svelte/transition";
  import { ms, rowOut, glide } from "./lib/motion";

  // Tags and people look the same as in the entry list (colours from the sidebar, "+N" when the row runs out of room).
  let { onopen, onapply, tagColor, personColor, version }: { onopen: (id: number) => void; onapply: () => void; tagColor: Map<string, string | null>; personColor: Map<string, string | null>; version: number } = $props();

  let brief = $state<Brief | null>(null);
  let nowSecs = $state(Math.floor(Date.now() / 1000));
  let error = $state("");
  let sequence = 0;

  async function load() {
    const mine = ++sequence;
    try {
      const now = await api.now();
      const next = await api.brief(endOfDay(now), endOfDay(now, SOON_DAYS));
      if (mine !== sequence) return;
      nowSecs = now;
      brief = next;
      error = "";
    } catch (e) {
      if (mine === sequence) error = errorText(e);
    }
  }
  $effect(() => { void version; void load(); });
  // "date": the due or snooze time; "new": added today, no date yet; "age": days since the last edit.
  type Mode = "date" | "new" | "age";
  const label = (r: Row, mode: Mode) => mode === "date"
    ? dueLabel(shownWhen({ due: r.follow_up_at, snooze: r.snooze_until, never: r.snooze_never, timing: r.timing_at }, nowSecs), nowSecs)
    : mode === "new"
      ? { text: "new", late: false }
      : { text: `${Math.max(0, Math.floor((nowSecs - r.modified_at) / 86400))} days`, late: false };

  // Date groups: each day gets a small header ("Today", "Tomorrow", "In 2 days") in a gap above its first row,
  // so the rows need no due text. Overdue rows have no day; they show a yellow "2d overdue" chip first in the tag line.
  const whenOf = (r: Row) => shownWhen({ due: r.follow_up_at, snooze: r.snooze_until, never: r.snooze_never, timing: r.timing_at }, nowSecs);
  const dayNo = (secs: number) => { const d = new Date(secs * 1000); return Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86400000); };
  const isLate = (r: Row) => label(r, "date").late;
  const dayHead = (rows: Row[], i: number, mode: Mode) => {
    const r = rows[i], w = whenOf(r);
    if (mode !== "date" || w === null || isLate(r)) return "";
    const prev = i > 0 ? rows[i - 1] : null, pw = prev ? whenOf(prev) : null;
    if (prev && pw !== null && !isLate(prev) && dayNo(pw) === dayNo(w)) return "";
    const n = dayNo(w) - dayNo(nowSecs);
    return n <= 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`;
  };
  const noDue = (_r: Row, mode: Mode) => mode === "date";

  const sections = $derived(
    (brief
      ? ([
          ["Due today and overdue", brief.due, "date"],
          ["Added today", brief.added, "new"],
          [`Due in the next ${SOON_DAYS} days`, brief.soon, "date"],
          ["Sitting untouched", brief.untouched, "age"],
        ] as [string, Row[], Mode][])
      : []).filter(([, rows]) => rows.length > 0),
  );
</script>

<svelte:window onfocus={load} />

<aside class="detail today" aria-label="Today">
  <header class="d-head"><span class="d-title">Today</span>
    <button type="button" class="chip today-apply" aria-label="Apply filter" title="Show this as the list: today and the next few days, ordered by due" onclick={onapply}>
      <span class="ta-label">Apply filter</span><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2 3h12L9.5 8.5V13l-3-1.5V8.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" /></svg>
    </button>
  </header>
  {#if error}
    <p class="info">{error}</p>
  {:else if brief && sections.length === 0}
    <p class="empty">Nothing needs you today.</p>
  {:else if !brief}
    <p class="empty">&nbsp;</p>
  {/if}
  {#each sections as [title, rows, mode] (title)}
      <div class="today-group" animate:glide={{ duration: ms() }} transition:slide={{ duration: ms() }}>
      <h3 class="brief-h">{title}</h3>
      <ul class="rows brief-rows" data-layout="two" data-help="reminders" use:hoverSweep>
        {#each rows.slice(0, 8) as r, i (r.id)}
          {@const head = dayHead(rows, i, mode)}
          <li class="row" class:day-start={head !== ""} class:no-due={noDue(r, mode)} animate:glide={{ duration: ms() }} in:fade={{ duration: ms() }} out:rowOut={{ duration: ms() }}>
            {#if head}<span class="day-head">{head}</span>{/if}
            <button type="button" class="row-hit" onclick={() => onopen(r.id)}>
              <span class="lead"><span class="dot {r.status}" title={r.status === "open" ? undefined : r.status}></span></span>
              <span class="imp-mark" class:on={r.important} aria-label={r.important ? "Important" : undefined}>{r.important ? "!" : ""}</span>
              <span class="text" class:blur={r.private}>{r.text}<span class="attachment-count" class:empty={!r.attachment_count} aria-label={`${r.attachment_count} attachments`}>{r.attachment_count ? `📎 ${r.attachment_count}` : ""}</span></span>

              <span class="meta" use:fitChips={(isLate(r) ? label(r, "date").text : "") + "#" + r.tags.join("|") + "#" + r.persons.join("|") + "#" + (r.handed_to ?? "")}>
                {#if mode === "date" && isLate(r)}<span class="tag late-chip">{label(r, mode).text}</span>{/if}
                {#each r.tags as t (t)}<span class="tag fit" data-help="tags" style:--tag-color={tagColor.get(t) ?? undefined} class:plain={!tagColor.get(t)}>{t}</span>{/each}
                {#each r.persons as p (p)}<span class="tag person fit" data-help="persons" style:--tag-color={personColor.get(p) ?? undefined}>{p}</span>{/each}
                {#if r.handed_to}<span class="tag plain fit" data-help="handoff">→ {r.handed_to}</span>{/if}
                <span class="tag plain more gone" aria-hidden="true" style:max-width="0px"></span></span>
              {#if !noDue(r, mode)}<span class="due" class:late={label(r, mode).late}>{label(r, mode).text}</span>{/if}
            </button>
          </li>
        {/each}
      </ul>
      </div>
  {/each}
</aside>

