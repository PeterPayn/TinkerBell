<script lang="ts">
  // One icon for how a task stands with the phone. The same drawing is used in the list rows, the Phone screen and
  // both help texts (and on the phone, `phone/phone-icon.js`). both: in sync; pending: a change waits to go
  // (dot); to_phone: the phone keeps its own changes, only ours arrive there (arrow).
  let { state, scale = 1 }: { state: "both" | "pending" | "to_phone"; scale?: number } = $props();
</script>

<svg viewBox="0 0 24 16" width={22 * scale} height={15 * scale} aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
  <rect x="13.5" y="1.5" width="6" height="13" rx="1.5" />
  {#if state === "to_phone"}
    <path d="M1.5 8h9M8 5l3 3-3 3" />
  {:else}
    <path d="M2 6.5a4 4 0 0 1 7-1.5M10 2v3H7M9 9.5a4 4 0 0 1-7 1.5M1 14v-3h3" />
  {/if}
  {#if state === "pending"}<circle cx="21.5" cy="3" r="2" fill="currentColor" stroke="none" />{/if}
</svg>
