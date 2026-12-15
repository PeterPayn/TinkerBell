<script lang="ts">
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import Modal from "./Modal.svelte";
  import { errorText } from "./lib/errors";
  import { ms } from "./lib/motion";
  import { api, type SyncConflict } from "./lib/api";
  import { fieldLabel, valueText } from "../../phone/sync.js";

  // Decide popup for the sync engine (PF3): a task changed on both sides, or one side deleted what the other changed.
  // Per field: keep this side's value, or take the other side's. Keep mine tells the phone to take it on the next Send.
  let { partner, partnerName = "the phone", onclose, ondone }: { partner: string; partnerName?: string; onclose: () => void; ondone: (message: string) => void } = $props();

  let items = $state<SyncConflict[]>([]);
  let failure = $state("");
  let decided = $state(0);

  async function load() {
    try {
      items = await api.syncConflicts(partner);
      if (items.length === 0) finish();
    } catch (e) {
      failure = errorText(e);
    }
  }
  onMount(load);

  function finish() {
    ondone(decided > 0 ? `Decided ${decided} ${decided === 1 ? "difference" : "differences"}.` : "Nothing to decide.");
    onclose();
  }

  async function pick(c: SyncConflict, takeTheirs: boolean) {
    try {
      await api.syncResolve(partner, c.uid, c.field, takeTheirs);
      decided += 1;
      items = items.filter((x) => !(x.uid === c.uid && x.field === c.field));
      if (items.length === 0) finish();
    } catch (e) {
      failure = errorText(e);
    }
  }
</script>

<Modal label="Decide" cls="syncdecide" {onclose}>
  <header class="d-head"><span class="d-title">Decide</span></header>
  <p class="d-note">These changed here and on {partnerName}. Keep mine tells {partnerName} to take it on the next Send.</p>
  {#if failure}<p class="scan-fail">{failure}</p>{/if}
  <ul class="decide-list">
    {#each items as c (c.uid + c.field)}
      <li class="decide-item" transition:fade={{ duration: ms() }}>
        <b class="decide-task">{c.text || "A task"}</b>
        <span class="d-note">{fieldLabel(c.field)}</span>
        {#if c.private}
          <span class="d-note">Private task: the values stay hidden.</span>
        {:else}
          <span class="decide-vals"><span>Mine: {valueText(c.field, c.mine)}</span><span>{partnerName}: {valueText(c.field, c.remote)}</span></span>
        {/if}
        <span class="confirm-btns">
          <button type="button" class="chip on" onclick={() => pick(c, false)}>Keep mine</button>
          <button type="button" class="chip" onclick={() => pick(c, true)}>Take theirs</button>
        </span>
      </li>
    {/each}
  </ul>
  <div class="confirm-btns">
    <button type="button" class="chip" onclick={onclose}>Close</button>
  </div>
</Modal>
