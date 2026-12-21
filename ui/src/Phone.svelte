<script lang="ts">
  import PhoneLegend from "./PhoneLegend.svelte";
  import { onMount, tick } from "svelte";
  import { fade } from "svelte/transition";
  import { api, type SyncPeer, type Tag } from "./lib/api";
  import Scan from "./Scan.svelte";
  import SyncDecide from "./SyncDecide.svelte";
  import { hintText, statusLine } from "../../phone/sync.js";
  import SendPhone from "./SendPhone.svelte";
  import { receiveFx } from "./lib/phonefx";
  import { ms } from "./lib/motion";
  import { uiState } from "./lib/uistate.svelte";
  import { PHONE_DROP_TAG, type Received } from "./lib/phoneimport";
  import qrcode from "../../phone/qr.js";

  // Play Store internal-test link for TinkerBell Pocket. Scan it with the phone to install the app.
  const APP_URL = "https://play.google.com/apps/internaltest/4698942447217553525";
  const appQr = (() => {
    const q = qrcode(0, "M");
    q.addData(APP_URL, "Byte");
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  })();

  // The Phone screen: what the phone link does, the two ways to use it, and a big stage where the QR code
  // or the camera shows. After a scan the received tasks stay here for review, under a big green Received
  // (or a red Incomplete), so you know at a glance whether the phone may answer Yes.
  let { onchange, say, onshow }: { onchange: () => void; say: (message: string) => void; onshow: () => void } = $props();

  const KEY = "ui.phone.last";
  const readLast = (): { text: string; at: number } | null => {
    try {
      return JSON.parse(uiState.get(KEY) ?? "null");
    } catch {
      return null;
    }
  };
  let last = $state(readLast());
  let mode = $state<"idle" | "scan" | "send" | "result">("idle");
  let got = $state<(Received & { message: string }) | null>(null);
  let list: HTMLElement | undefined = $state();

  // The sync status line and the differences waiting for a decision (PF3). Read again whenever the stage changes.
  let peer = $state<SyncPeer | null>(null);
  let waiting = $state(0);
  let pending = $state<{ items: { text: string; deleted: boolean }[]; unlinked_from_phone: number } | null>(null);
  let showPending = $state(false);
  let deciding = $state(false);
  let hintGone = $state(false);
  const line = $derived(peer ? statusLine(peer.name, peer.last_sent, peer.last_received, Math.floor(Date.now() / 1000)) : "");
  async function refreshSync() {
    try {
      peer = await api.syncPeer();
      waiting = peer ? (await api.syncConflicts(peer.id)).length : 0;
      pending = peer ? await api.syncPending(peer.id) : null;
    } catch {
      peer = null;
      waiting = 0;
      pending = null;
    }
  }
  const hint = $derived(got?.sync && !hintGone ? hintText(got.sync.report, "the PC", "the phone") : "");

  // The two tags the phone link works with, shown the way tags look everywhere else.
  let tagColors = $state<Record<string, string | null>>({});
  onMount(() => {
    api.listTags().then((all: Tag[]) => (tagColors = Object.fromEntries(all.map((t) => [t.name, t.color])))).catch(() => {});
  });

  // How many open tasks Send to phone would carry now, shown on the button. Read again whenever the stage changes.
  let outCount = $state<number | null>(null);
  const refreshCount = () => api.phoneOutbox().then(async (box) => { const peerNow = await api.syncPeer().catch(() => null); const p = peerNow ? await api.syncPending(peerNow.id).catch(() => null) : null; outCount = Math.max(box.entries.length, p?.items.length ?? 0); }).catch(() => {});
  $effect(() => {
    void mode;
    refreshCount();
    void refreshSync();
  });

  // Test tasks for the transfer: one click adds the next one, tagged ToPhone, so Send to phone has something to carry.
  const TESTS = [
    "Teach the stapler to whistle",
    "Water the plant that is judging me",
    "Rename the printer to something less hostile",
    "Find the sock that started it all",
    "Draft a polite note to the office microwave",
    "Alphabetize the snack drawer",
    "Return the borrowed umbrella before it files for asylum",
    "Pick a song for the next lift ride",
    "Put the kettle on, then forget it, then put it on again",
    "Write a haiku about the Monday meeting",
    "Reply to the email from three weeks ago with great confidence",
    "Check whether the rubber duck has opinions on the code",
    "Look for the good pen in the pen cup of bad pens",
    "Schedule a short nap, call it a focus block",
    "Defrost something ambitious for dinner",
    "Update the password that is currently a pet's name",
    "Name the new spreadsheet like a ship",
    "Count the open browser tabs, then half of them",
    "Thank the colleague who fixed it without being asked",
    "Walk to the window and look at a tree for one minute",
  ];
  const TEST_KEY = "ui.phone.test_at";
  let testAt = Number.parseInt(uiState.get(TEST_KEY) ?? "0", 10) || 0;
  async function addTest() {
    const text = TESTS[testAt % TESTS.length];
    testAt = (testAt + 1) % TESTS.length;
    uiState.set(TEST_KEY, String(testAt));
    try {
      const tag = await api.findOrCreateTag("ToPhone");
      await api.createEntry(text, [tag.id]);
      say(`Test task added with the tag ToPhone: ${text}`);
      onchange();
      refreshCount();
    } catch {
      say("The test task could not be added.");
    }
  }

  function remember(text: string) {
    last = { text, at: Date.now() };
    uiState.set(KEY, JSON.stringify(last));
  }
  const when = (at: number) => new Date(at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

  async function scanned(message: string, rec?: Received) {
    say(message);
    onchange();
    remember(message);
    if (!rec) {
      mode = "idle";
      return;
    }
    got = { ...rec, message };
    hintGone = false;
    mode = "result";
    await tick();
    receiveFx([...(list?.querySelectorAll<HTMLElement>(".recv-item") ?? [])], PHONE_DROP_TAG);
  }
</script>

<section class="content phone-screen" aria-label="Phone">
  <div class="phone-left">
    <h2 class="phone-title">Phone</h2>
    <p>Move tasks between TinkerBell and your phone with QR codes. Nothing goes over the internet.</p>
    <p><b>Send to phone</b> sends every task that is on the phone (the mark at the right of a row), plus your tag and person names. Open TinkerBell Pocket on the phone, choose Get from PC and point the camera at the codes shown here.</p>
    <p>With an up to date phone app every transfer stands on its own: nothing to confirm on either side, and it is fine to stop after one scan.</p>
    <p><b>Scan phone entries</b> turns on the camera here. On the phone choose Send to PC and hold it up. Tasks made on the phone stay on the phone and update each other.</p>
    <div class="phone-app" aria-label="Phone app">
      <div class="phone-app-qr" role="img" aria-label="QR code to install the phone app">{@html appQr}</div>
      <p class="d-note">Get the phone app: scan this with the phone camera.</p>
    </div>
    <div class="phone-actions">
      <button type="button" class="chip on" aria-pressed={mode === "send"} onclick={() => ((got = null), (mode = "send"))}>Send to phone{#if outCount !== null} ({outCount} {outCount === 1 ? "task" : "tasks"}){/if}</button>
      <button type="button" class="chip on" aria-pressed={mode === "scan"} onclick={() => ((got = null), (mode = "scan"))}>Scan phone entries</button>
      <button type="button" class="chip phone-test" onclick={addTest}>Create test task for phone transfer</button>
    </div>
    {#if last}<p class="d-note phone-last">Last transfer, {when(last.at)}: {last.text}</p>{/if}
    {#if line}<p class="d-note sync-line">{line}</p>{/if}
    <PhoneLegend />
    {#if pending && (pending.items.length > 0 || pending.unlinked_from_phone > 0)}
      <p class="d-note sync-pending">
        {#if pending.items.length > 0}
          <button type="button" class="chip" onclick={() => (showPending = !showPending)}>Next Send to phone: {pending.items.length} {pending.items.length === 1 ? "task" : "tasks"}</button>
        {/if}
        {#if pending.unlinked_from_phone > 0}{pending.unlinked_from_phone} from the phone join the link after the phone's next Send to PC.{/if}
      </p>
      {#if showPending}
        <ul class="d-note sync-pending-list">
          {#each pending.items.slice(0, 20) as it}<li>{it.deleted ? "Deleted: " : ""}{it.text}</li>{/each}
          {#if pending.items.length > 20}<li>and {pending.items.length - 20} more</li>{/if}
        </ul>
      {/if}
    {/if}
    {#if waiting > 0}<div class="phone-actions"><button type="button" class="chip on" onclick={() => (deciding = true)}>Decide ({waiting})</button></div>{/if}
  </div>

  {#if mode !== "idle"}
  <div class="phone-stage" transition:fade={{ duration: ms() }}>
    {#if mode === "scan"}
      <div class="stage-pane" transition:fade={{ duration: ms() }}>
        <Scan inline onclose={() => mode === "scan" && (mode = "idle")} ondone={scanned} />
      </div>
    {:else if mode === "send"}
      <div class="stage-pane" transition:fade={{ duration: ms() }}>
        <SendPhone inline onclose={() => mode === "send" && (mode = "idle")} ondone={(message) => { say(message); onchange(); remember(message); }} />
      </div>
    {:else if mode === "result" && got}
      <div class="stage-pane" transition:fade={{ duration: ms() }}>
      <div class="phone-panel recv">
        <header class="d-head"><span class="d-title">Received from the phone</span></header>
        <div class="got-box" class:bad={!got.ok} role="status">
          <b class="got-head">{got.headline}</b>
          <span class="got-note">{got.problem || (got.sync ? "" : "Answer Yes on the phone.")}</span>
        </div>
        {#if hint}
          <p class="d-note sync-hint" role="note">{hint} <button type="button" class="chip" onclick={() => (hintGone = true)}>Dismiss</button></p>
        {/if}
        {#if got.sync && got.sync.open > 0}
          <p class="d-note">{got.sync.open} {got.sync.open === 1 ? "difference needs" : "differences need"} your decision. <button type="button" class="chip on" onclick={() => (deciding = true)}>Decide</button></p>
        {/if}
        <p class="d-note">{got.message}.</p>
        <ul class="recv-list" bind:this={list}>
          {#each got.titles as t, i (i)}<li class="recv-item" style:animation-delay="{i * ms() * 0.6}ms">{t}</li>{/each}
        </ul>
        <div class="confirm-btns">
          <button type="button" class="chip" onclick={() => (mode = "idle")}>Close</button>
          <button type="button" class="chip on" onclick={onshow}>Show in Tasks</button>
        </div>
      </div>
      </div>
    {/if}
  </div>
  {/if}

  {#if deciding && peer}
    <SyncDecide partner={peer.id} partnerName={peer.name || "the phone"} onclose={() => ((deciding = false), void refreshSync())}
      ondone={(message) => { say(message); onchange(); remember(message); if (got?.sync) got = { ...got, sync: { ...got.sync, open: 0 } }; }} />
  {/if}
</section>
