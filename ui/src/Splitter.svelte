<script lang="ts">
  import type { ListState } from "./lib/listState.svelte";
  let { panel }: { panel: ListState["panel"] } = $props();
</script>
    <!-- A focusable separator is an interactive ARIA widget (a window splitter); Svelte's check does not know that. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div class="splitter" class:on={panel.splitting} role="separator" aria-orientation="vertical" aria-label="Panel width. Drag, or use the arrow keys; double-click resets."
      aria-valuemin={panel.DETAIL_MIN} aria-valuemax={panel.detailMax} aria-valuenow={panel.detailW ?? 380} tabindex="0" data-help="reminders"
      title="Drag to resize. Double-click resets." onpointerdown={panel.splitDown} onkeydown={panel.splitKey} ondblclick={panel.splitReset}></div>
