<script lang="ts">
  // The folder glyph: a thin outline in the same stroke as the hide / unhide eye, so both read as one set.
  let { size = 14 }: { size?: number } = $props();
</script>

<svg class="folder-icon" viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
  <path d="M1.5 4.5a1 1 0 0 1 1-1h3.2l1.6 1.8h6.2a1 1 0 0 1 1 1v5.7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
</svg>
