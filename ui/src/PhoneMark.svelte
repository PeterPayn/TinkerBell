<script lang="ts">
  // One icon for how a task stands with the phone. The same drawing is used in the list rows, the Phone screen and
  // both help texts (and on the phone, `phone/phone-icon.js`). both: in sync; pending: a change waits to go
  // (phone filled in); to_phone: the phone keeps its own changes, only ours arrive there (arrow).
  let { state, scale = 1 }: { state: "both" | "pending" | "to_phone"; scale?: number } = $props();
</script>

<svg viewBox="0 0 24 16" width={22 * scale} height={15 * scale} aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
  <rect x="13.5" y="1.5" width="6" height="13" rx="1.5" fill={state === "pending" ? "currentColor" : "none"} />
  {#if state === "to_phone"}
    <path d="M1.5 8h9m-3-3 3 3-3 3" />
  {:else}
    <path d="M1.5 6a4.7 4.7 0 0 1 9 0m0-3.2V6H7.3M10.5 10a4.7 4.7 0 0 1-9 0m0 3.2V10h3.2" />
  {/if}
</svg>
