<script lang="ts">
  import { fade } from "svelte/transition";
  import { ms } from "./lib/motion";
  import type { SparkDraft } from "./lib/sparkDraft.svelte";
  let { s }: { s: SparkDraft } = $props();
</script>
  <div class="line-wrap" data-help="capture">
    <div class="line-mirror" class:multi={s.multi} aria-hidden="true" bind:this={s.mirror}>{#each s.drawn as seg}{#if seg.kind}<span class="tok {seg.kind}" class:desc={seg.desc} class:fresh={seg.fresh} style:--tok-color={seg.color}>{seg.text}</span>{:else if seg.desc}<span class="desc">{seg.text}</span>{:else}{seg.text}{/if}{/each}</div>
    <!-- svelte-ignore a11y_autofocus -->
    {#if s.multi}
      <textarea
        id="line"
        aria-label="Type a thought"
        class:blurred={s.blurred}
        readonly={s.blurred}
        class:editing={s.editing}
        class:saving={s.ghost !== ""}
        autocomplete="off"
        spellcheck="false"
        placeholder={s.helpNote ? "No help for that yet. What should it explain? Enter saves" : ""}
        bind:this={s.input}
        bind:value={s.line}
        oninput={() => { s.oninput(); s.syncMirror(); }}
        onscroll={s.syncMirror}
        onkeydown={s.onkeydown}
      ></textarea>
    {:else}
    <input
      id="line"
      aria-label="Type a thought"
      class:blurred={s.blurred}
      readonly={s.blurred}
      class:editing={s.editing}
      class:saving={s.ghost !== ""}
      type="text"
      autocomplete="off"
      spellcheck="false"
      placeholder={s.helpNote ? "No help for that yet. What should it explain? Enter saves" : ""}
      autofocus
      bind:this={s.input}
      bind:value={s.line}
      oninput={() => { s.oninput(); s.syncMirror(); }}
      onscroll={s.syncMirror}
      onkeydown={s.onkeydown}
    />
    {/if}
    {#key s.drops}
      {#if s.dropped}<span class="ghost drop" aria-hidden="true">{s.dropped}</span>{/if}
    {/key}
    {#key s.saves}
      {#if s.ghost}<span class="ghost">{s.ghost}</span>{/if}
    {/key}
    {#if s.message}
      <!-- A short message fades in over the right end of the line and never adds a row. -->
      <span class="spark-msg" role="status" transition:fade={{ duration: ms() }}>{s.message}</span>
    {/if}
    {#if !s.helpNote}
      <!-- The empty line's hint, always the same, with key caps (a placeholder cannot show them). -->
      <span class="line-hint" class:multi={s.multi} class:gone={s.line !== "" || s.ghost !== ""} aria-hidden="true">Type a thought, remember on <kbd>Enter</kbd>, <kbd>Esc</kbd> returns to the previous program</span>
    {/if}
  </div>
