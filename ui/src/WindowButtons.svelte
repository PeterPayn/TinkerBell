<script lang="ts">
  import { api } from "./lib/api";
  import { helpMode, setHelp } from "./lib/helpmode.svelte";
  import bell from "./assets/tinkerbell.png";
  import sparkIcon from "./assets/spark.png";

  // The same three buttons in both windows: hand-over, minimize, close.
  let { kind, hotkey = "" }: { kind: "spark" | "main"; hotkey?: string } = $props();

  const spark = $derived(kind === "spark");

  // Eye: hide this window from screenshots, recordings and screen sharing.
  let hidden = $state(false);
  let supported = $state(true);
  let note = $state("");
  let noteTimer: ReturnType<typeof setTimeout>;
  // Pin (Spark only): Spark stays on top of other windows, or acts like a normal window.
  let pinned = $state(true);
  api.status().then((s) => {
    pinned = s.spark_pinned;
    hidden = spark ? s.hide_spark : s.hide_main;
    supported = s.capture_supported;
  });
  async function toggleEye() {
    clearTimeout(noteTimer);
    if (!supported) {
      note = "This Windows version cannot hide windows from capture (needs Windows 10 2004 or newer).";
    } else {
      try {
        hidden = await api.setHideFromCapture(kind, !hidden);
        note = "";
      } catch (e) {
        note = `Could not change it: ${e}`;
      }
    }
    if (note) noteTimer = setTimeout(() => (note = ""), 5000);
  }
  async function togglePin() {
    try {
      pinned = await api.setSparkPinned(!pinned);
    } catch {
      // The pin keeps its old state.
    }
  }
  const pinText = $derived(pinned ? "Pinned: Spark stays on top. Click to unpin" : "Not pinned: other windows can cover Spark. Click to pin on top");
  const eyeText = $derived(hidden ? "Hidden from capture. Click to show again" : "Visible to capture. Click to hide from screenshots and screen sharing");
  const handOverText = $derived(spark ? "Call TinkerBell" : "Hand over to Spark");
  const minimizeText = $derived(spark ? `Hide Spark (${hotkey} brings it back)` : "Minimize");
</script>

<!-- Mouse down on a window button must not take focus from the line. -->
<div class="winbtns" role="group" aria-label="Window">
  <button type="button" class="wbtn eye" data-help="settings" class:on={hidden} class:disabled={!supported} title={eyeText} aria-label="Hide from capture" aria-pressed={hidden} onmousedown={(e) => e.preventDefault()} onclick={toggleEye}>
    {#if hidden}
      <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M1 6s1.8-3.2 5-3.2S11 6 11 6s-1.8 3.2-5 3.2S1 6 1 6z"/><circle cx="6" cy="6" r="1.4"/><path d="M2 10 10 2"/></svg>
    {:else}
      <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M1 6s1.8-3.2 5-3.2S11 6 11 6s-1.8 3.2-5 3.2S1 6 1 6z"/><circle cx="6" cy="6" r="1.4"/></svg>
    {/if}
  </button>
  {#if spark}
    <button type="button" class="wbtn pin" data-help="capture" class:on={pinned} title={pinText} aria-label="Keep Spark on top" aria-pressed={pinned} onmousedown={(e) => e.preventDefault()} onclick={togglePin}>
      <!-- A pushpin: upright when pinned, tilted when not. -->
      <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" style:transform={pinned ? "none" : "rotate(45deg)"} style:transition="transform var(--fade) ease"><path d="M4 1.5h4M4.8 1.5v3L3.2 6.6h5.6L7.2 4.5v-3M6 6.6v4"/></svg>
    </button>
  {/if}
  <button type="button" class="help-q" class:on={helpMode.on} aria-pressed={helpMode.on} aria-label="Help mode" title="Help mode: click this, then click anything to see its help (Esc ends it)"
    onmousedown={(e) => e.preventDefault()} onclick={() => setHelp(!helpMode.on)}>?</button>
  <button type="button" class="wbtn handover" data-help="capture" title={handOverText} aria-label={handOverText} onmousedown={(e) => e.preventDefault()} onclick={() => api.handOver(kind)}>
    {#if spark}
      <span class="theme-mark mark-24"><img class="bellicon" src={bell} width="24" height="24" alt="" draggable="false" /></span>
    {:else}
      <img class="bellicon" src={sparkIcon} width="24" height="24" alt="" draggable="false" />
    {/if}
  </button>
  <button type="button" class="wbtn" data-help="capture" title={minimizeText} aria-label={spark ? "Hide Spark" : "Minimize TinkerBell"} onmousedown={(e) => e.preventDefault()} onclick={() => api.minimizeWindow(kind)}>
    <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M2.5 6h7"/></svg>
  </button>
  {#if !spark}
    <button type="button" class="wbtn" title="Maximize or restore" aria-label="Maximize or restore TinkerBell" onmousedown={(e) => e.preventDefault()} onclick={() => api.toggleMaximize()}>
      <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><rect x="2.5" y="2.5" width="7" height="7" rx="1"/></svg>
    </button>
  {/if}
  <button type="button" class="wbtn close" data-help="capture" title={spark ? "Close Spark" : "Close TinkerBell"} aria-label={spark ? "Close Spark" : "Close TinkerBell"} onmousedown={(e) => e.preventDefault()} onclick={() => api.closeWindow(kind)}>
    <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M3 3l6 6M9 3 3 9"/></svg>
  </button>
</div>
{#if note}<div class="winnote" role="status">{note}</div>{/if}
