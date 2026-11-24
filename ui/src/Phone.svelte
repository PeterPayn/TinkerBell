<script lang="ts">
  import { onMount, tick } from "svelte";
  import { fade } from "svelte/transition";
  import { api, type Tag } from "./lib/api";
  import Scan from "./Scan.svelte";
  import SendPhone from "./SendPhone.svelte";
  import { receiveFx } from "./lib/phonefx";
  import { ms } from "./lib/motion";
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

  const KEY = "tinkerbell.phone.last";
  const readLast = (): { text: string; at: number } | null => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "null");
    } catch {
      return null;
    }
  };
  let last = $state(readLast());
  let mode = $state<"idle" | "scan" | "send" | "result">("idle");
  let got = $state<(Received & { message: string }) | null>(null);
  let list: HTMLElement | undefined = $state();

  // The two tags the phone link works with, shown the way tags look everywhere else.
  let tagColors = $state<Record<string, string | null>>({});
  onMount(() => {
    api.listTags().then((all: Tag[]) => (tagColors = Object.fromEntries(all.map((t) => [t.name, t.color])))).catch(() => {});
  });

  // How many open tasks Send to phone would carry now, shown on the button. Read again whenever the stage changes.
  let outCount = $state<number | null>(null);
  const refreshCount = () => api.phoneOutbox().then((box) => (outCount = box.entries.length)).catch(() => {});
  $effect(() => {
    void mode;
    refreshCount();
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
  const TEST_KEY = "tinkerbell.phone.test";
  const readTest = (): number => {
    try {
      return Number.parseInt(localStorage.getItem(TEST_KEY) ?? "0", 10) || 0;
    } catch {
      return 0;
    }
  };
  let testAt = readTest();
  async function addTest() {
    const text = TESTS[testAt % TESTS.length];
    testAt = (testAt + 1) % TESTS.length;
    try {
      localStorage.setItem(TEST_KEY, String(testAt));
    } catch {
      // The cycle restarts next time, still works.
    }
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
    try {
      localStorage.setItem(KEY, JSON.stringify(last));
    } catch {
      // Not remembered, still works.
    }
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
    mode = "result";
    await tick();
    receiveFx([...(list?.querySelectorAll<HTMLElement>(".recv-item") ?? [])], PHONE_DROP_TAG);
  }
</script>

<section class="content phone-screen" aria-label="Phone">
  <div class="phone-left">
    <h2 class="phone-title">Phone</h2>
    <p>Move tasks between TinkerBell and your phone with QR codes. Nothing goes over the internet.</p>
    <p><b>Send to phone</b> sends every open task that has the tag <span class="chip tagchip inline-tag" style:--tag-color={tagColors.ToPhone ?? undefined}>ToPhone</span>, plus your tag and person names. Open TinkerBell Pocket on the phone, choose Get from PC and point the camera at the codes shown here.</p>
    <p><b>Scan phone entries</b> turns on the camera here. On the phone choose Send to PC and hold it up. The new tasks get the tag <span class="chip tagchip inline-tag" style:--tag-color={tagColors[PHONE_DROP_TAG] ?? undefined}>{PHONE_DROP_TAG}</span>.</p>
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
  </div>

  {#if mode !== "idle"}
  <div class="phone-stage" transition:fade={{ duration: ms() }}>
    {#if mode === "scan"}
      <Scan inline onclose={() => mode === "scan" && (mode = "idle")} ondone={scanned} />
    {:else if mode === "send"}
      <SendPhone inline onclose={() => mode === "send" && (mode = "idle")} ondone={(message) => { say(message); onchange(); remember(message); }} />
    {:else if mode === "result" && got}
      <div class="phone-panel recv">
        <header class="d-head"><span class="d-title">Received from the phone</span></header>
        <div class="got-box" class:bad={!got.ok} role="status">
          <b class="got-head">{got.headline}</b>
          <span class="got-note">{got.problem || "Answer Yes on the phone."}</span>
        </div>
        <p class="d-note">{got.message}.</p>
        <ul class="recv-list" bind:this={list}>
          {#each got.titles as t, i (i)}<li class="recv-item" style:animation-delay="{i * ms() * 0.6}ms">{t}</li>{/each}
        </ul>
        <div class="confirm-btns">
          <button type="button" class="chip" onclick={() => (mode = "idle")}>Close</button>
          <button type="button" class="chip on" onclick={onshow}>Show in Tasks</button>
        </div>
      </div>
    {/if}
  </div>
  {/if}
</section>
