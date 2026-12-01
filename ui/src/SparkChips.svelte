<script lang="ts">
  import { fade } from "svelte/transition";
  import { flip as tileFlip } from "svelte/animate";
  import { ms, slotIn, slotOut } from "./lib/motion";
  import { fallbackColor } from "../../phone/compose.js";
  import { repeatLabel } from "./lib/repeat";
  import { api } from "./lib/api";
  import type { SparkDraft } from "./lib/sparkDraft.svelte";
  let { s }: { s: SparkDraft } = $props();
</script>
{#snippet smartChips()}
  <button type="button" class="chip smart" data-help="smart" class:on={s.onPrivate || s.typedPrivate} title="Private" onmousedown={(e) => e.preventDefault()} onclick={() => { if (!s.viewing && s.typedPrivate) { s.removeTypedSmart("private"); return; } if (s.onEntry((id) => api.updateEntry(id, { private: !s.onPrivate }))) return; s.priv = !s.priv; s.input?.focus(); }}>
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>Private
  </button>
  <button type="button" class="chip smart" data-help="smart" class:on={s.onImportant || s.typedImportant} title="Important: the next entry goes to the top of the lists once it is due" onmousedown={(e) => e.preventDefault()} onclick={() => { if (!s.viewing && s.typedImportant) { s.removeTypedSmart("important"); return; } if (s.onEntry((id) => api.updateEntry(id, { important: !s.onImportant }))) return; s.important = !s.important; s.input?.focus(); }}>
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>Important
  </button>
  <button type="button" class="chip smart plus" data-help="smart" class:on={s.onInbox || s.shownDue !== null || s.typedInbox || (!s.viewing && s.typedDue !== null) || s.typedEvery !== null} title={s.onInbox || s.shownDue !== null || s.typedEvery ? `More: ${[s.onInbox ? "Review" : "", s.shownDue ? "due " + s.dueText(s.shownDue) : "", s.typedEvery ? "repeats " + repeatLabel(s.typedEvery) : ""].filter(Boolean).join(", ")}` : "More: Review, due date"} aria-label="More: Review, due date" onmousedown={(e) => e.preventDefault()} onclick={(e) => s.openPopup("extras", e)}>Due<span class="dd" aria-hidden="true">▾</span></button>
{/snippet}

  <div class="tags">
    <!-- The suggestion row and the chip row share one slot and crossfade. -->
    <div class="chip-slot">
    {#if s.hint !== null}
      <div class="chips suggest" role="listbox" transition:fade={{ duration: ms() }}>
        {#each s.suggestions as t, i (t.id)}
          <button type="button" class="chip" class:on={i === s.sel} onmousedown={(e) => e.preventDefault()} onclick={() => s.pick(t)}>{s.hintKind === "tag" ? "#" : ""}{t.name}</button>
        {:else}
          <span class="info">
            {#if s.hintKind === "tag"}{s.hint === "" ? "No tags yet" : `New tag "${s.hint}": press Enter`}
            {:else if s.hintKind === "plus"}{s.hint === "" ? "Type a name: Enter creates a new person" : `New person "${s.hint}": press Enter`}
            {:else}No active person matches{/if}
          </span>
        {/each}
      </div>
    {:else}
      <!-- Mouse down on a chip must not take focus from the line. -->
      <div class="chips" role="group" aria-label="Tags" bind:this={s.chipsEl} transition:fade={{ duration: ms() }}>
        {@render smartChips()}
        <span class="sep" aria-hidden="true"></span>
        {#each s.visibleRow as t (t.name.toLowerCase())}
          <button animate:tileFlip={{ duration: ms() }} in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }} type="button" class="chip tagchip" data-help="capture" aria-pressed={s.isSelected(t)} class:on={s.isSelected(t)} class:once={s.pendingIds.has(t.id)} style:--tag-color={t.color ?? undefined} onmousedown={(e) => e.preventDefault()} onclick={() => s.toggle(t)}>{t.name}</button>
        {/each}
        {#if s.visibleRow.length < s.totalTags || (s.folding > 0 && s.keepMore)}
          <button in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }} type="button" class="chip more" data-help="capture" class:lit={s.hiddenSelected} title={s.hiddenSelected ? "Selected tags are hidden here: click to see all" : "Show all tags"} onmousedown={(e) => e.preventDefault()} onclick={(e) => s.openPopup("tags", e)}>+{s.moreLabel(s.totalTags - s.visibleRow.length)}</button>
        {/if}
        {#if s.pItems.length > 0}
          <span class="sep" aria-hidden="true" in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }}></span>
          {#each s.pItems as it (it.key)}
            <button animate:tileFlip={{ duration: ms() }} in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }} type="button" class="chip personchip" style:--tag-color={it.person?.color ?? fallbackColor(it.name)} data-help="persons" class:on={(it.active || it.once) && !it.off} aria-pressed={(it.active || it.once) && !it.off} class:once={it.once || it.off} class:off={it.off} title={it.off ? "Switched off for the entry you are typing" : "Person: click to toggle"} onmousedown={(e) => e.preventDefault()} onclick={() => it.person ? s.togglePerson(it.person) : s.removeTypedPerson(it.name)}><span class="nm">{it.name}</span></button>
          {/each}
        {/if}
        {#if s.pHidden > 0 || (s.folding > 0 && s.keepPersonMore)}
          <button in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }} type="button" class="chip more" data-help="capture" title="Show all people" onmousedown={(e) => e.preventDefault()} onclick={(e) => s.openPopup("persons", e)}>+{s.personMoreLabel(s.pHidden)}</button>
        {/if}
      </div>
    {/if}
    </div>
    <div class="flags">
      {#if s.warning}
        <button in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }} type="button" class="chip warn" data-help="capture" title={`${s.warning.text}. Click to open Settings.`} onmousedown={(e) => e.preventDefault()} onclick={s.openSettings}>⚠ {s.warning.word}</button>
      {/if}
      {#if s.dueCount > 0}
        <span in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }} class="dueinfo" data-help="reminders" title="Entries that are due. Manage them in TinkerBell.">{s.dueCount} due</span>
      {/if}
    </div>
  </div>
