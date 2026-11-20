<script lang="ts">
  import { tick } from "svelte";
  import Scan from "./Scan.svelte";
  import SendPhone from "./SendPhone.svelte";
  import { receiveFx } from "./lib/phonefx";
  import { PHONE_DROP_TAG, type Received } from "./lib/phoneimport";
  import qrcode from "../../phone/qr.js";

  // Play Store internal-test link for Pocket Spark. Scan it with the phone to install the app.
  const APP_URL = "https://play.google.com/apps/internaltest/4698942447217553525";
  const appQr = (() => {
    const q = qrcode(0, "M");
    q.addData(APP_URL, "Byte");
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  })();

  // The Phone screen: what the phone link does, the two ways to use it, and a big stage where the QR code
  // or the camera shows. After a scan the received tasks stay here for review, with the receipt code the
  // phone shows too, so you know when it is safe to delete them there.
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
    <p><b>Send to phone</b> shows codes here. Open Pocket Spark on the phone, choose Get from PC and point the camera at them.</p>
    <p><b>Scan phone entries</b> turns on the camera here. On the phone choose Send to PC and hold it up. The new tasks get the tag {PHONE_DROP_TAG}.</p>
    <div class="phone-app" aria-label="Phone app">
      <div class="phone-app-qr" role="img" aria-label="QR code to install the phone app">{@html appQr}</div>
      <p class="d-note">Get the phone app: scan this with the phone camera.</p>
    </div>
    <div class="phone-actions">
      <button type="button" class="chip on" aria-pressed={mode === "send"} onclick={() => (mode = "send")}>Send to phone</button>
      <button type="button" class="chip on" aria-pressed={mode === "scan"} onclick={() => (mode = "scan")}>Scan phone entries</button>
    </div>
    {#if last}<p class="d-note phone-last">Last transfer, {when(last.at)}: {last.text}</p>{/if}
  </div>

  <div class="phone-stage">
    {#if mode === "scan"}
      <Scan inline onclose={() => mode === "scan" && (mode = "idle")} ondone={scanned} />
    {:else if mode === "send"}
      <SendPhone inline onclose={() => mode === "send" && (mode = "idle")} ondone={(message) => { say(message); onchange(); remember(message); }} />
    {:else if mode === "result" && got}
      <div class="phone-panel recv">
        <header class="d-head"><span class="d-title">Received from the phone</span></header>
        <p class="receipt">Receipt code <b>{got.code}</b>. The phone should show the same code. Then you can delete them there.</p>
        <p class="d-note">{got.message}.</p>
        <ul class="recv-list" bind:this={list}>
          {#each got.titles as t, i (i)}<li class="recv-item" style:animation-delay="{i * 120}ms">{t}</li>{/each}
        </ul>
        <div class="confirm-btns">
          <button type="button" class="chip" onclick={() => (mode = "idle")}>Close</button>
          <button type="button" class="chip on" onclick={onshow}>Show in Tasks</button>
        </div>
      </div>
    {:else}
      <p class="phone-empty">The QR code or the camera shows here.<br />Choose Send to phone or Scan phone entries.</p>
    {/if}
  </div>
</section>
