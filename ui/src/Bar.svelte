<script lang="ts">
  import WindowButtons from "./WindowButtons.svelte";
  import SparkLine from "./SparkLine.svelte";
  import SparkChips from "./SparkChips.svelte";
  import { createSparkDraft } from "./lib/sparkDraft.svelte";
  const s = createSparkDraft();
</script>
<!-- Whenever Spark gets focus (hotkey or click), the cursor goes into the line. -->
<svelte:window onfocus={() => { s.refreshChips(); s.refreshDue(true); s.input?.focus(); }} onresize={() => { s.width = window.innerWidth; s.winH = window.innerHeight; s.measureSingle(); s.noteUserSize(); s.fit(false); }} onmousedown={(e) => { if (s.popup && !(e.target as HTMLElement).closest(".chip.more, .chip.plus")) s.closePopup(); }} onblur={s.onWindowBlur} />

<div class="spark-root" class:multi={s.multi}>
<div class="grid" bind:this={s.grid}>
<div class="grip" data-help="capture" data-tauri-drag-region></div>
<!-- Mouse down on a window button must not take focus from the line. The eye button (N5) gets its spot here. -->
<WindowButtons kind="spark" hotkey={s.hotkey} />
  <SparkLine {s} />
  <SparkChips {s} />
</div>
</div>
