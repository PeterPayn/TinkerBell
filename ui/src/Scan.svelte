<script lang="ts">
  import { errorText } from "./lib/errors";
  import { onDestroy, onMount } from "svelte";
  import Modal from "./Modal.svelte";
  import jsQR from "jsqr";
  import { FrameCollector } from "../../phone/frames.js";
  import Decide from "./Decide.svelte";
  import { api, type PhoneConflict, type SyncMessage } from "./lib/api";
  import { receivedOf } from "./lib/received";
  import { importMessage, importPhoneLines, planPhoneBatch, type PhoneBatch, type Received } from "./lib/phoneimport";

  // Scan from phone: the webcam reads the QR codes that TinkerBell Pocket shows, collects the frames,
  // and imports the lines when the batch is complete. The camera is off as soon as it is done or closed.
  let { onclose, ondone, inline = false }: { onclose: () => void; ondone: (message: string, got?: Received) => void; inline?: boolean } = $props();

  let video: HTMLVideoElement;
  let canvas: HTMLCanvasElement;
  let status = $state("Starting the camera…");
  let got = $state(0);
  let count = $state(0);
  let failure = $state("");
  let stream: MediaStream | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;
  // Tasks that changed on both sides wait here for the user's decision (the Decide popup).
  // The laptop version (change time) each conflict was shown with: a decision only holds while it is still that version.
  let seenAt: Record<string, number> = {};
  let pending = $state<{ batch: PhoneBatch; found: PhoneConflict[] } | null>(null);
  let busy = false;
  const collector = new FrameCollector();

  function stop() {
    stopped = true;
    clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    if (video) video.srcObject = null;
  }

  // A sync message (v7) from a phone that speaks it: one complete, one-way transfer. Nothing to confirm on the phone.
  async function takeSync(msg: SyncMessage) {
    status = "Applying…";
    try {
      const report = await api.syncReceive(msg);
      const open = (await api.syncConflicts(msg.device)).length;
      const n = msg.entries.length;
      const who = msg.name || "the phone";
      const parts = [`${report.created} new`, `${report.updated} changed`, `${report.deleted} deleted`];
      const message = `Received ${n} ${n === 1 ? "task" : "tasks"} from ${who}: ${parts.join(", ")}${open > 0 ? `, ${open} to decide` : ""}`;
      const titles = msg.entries.filter((e) => !e.deleted).map((e) => e.fields.text);
      ondone(message, { ok: true, headline: `Received: ${n} ${n === 1 ? "task" : "tasks"}`, problem: "", titles, sync: { device: msg.device, name: who, report, open } });
      onclose();
    } catch (e) {
      failure = `Import failed: ${errorText(e)}`;
    }
  }

  async function finish(batch: PhoneBatch, decisions: Record<string, string>) {
    status = "Importing…";
    try {
      const res = await importPhoneLines(batch.lines, batch.done, batch.changes, batch.tasks, decisions, batch, seenAt);
      let msg = importMessage(res);
      // Offline update hint: once per PC version + app version, when the phone knows a newer PC version.
      if (batch.exe) {
        const hint = await api.phoneExeHint(batch.exe, batch.app ?? "").catch(() => null);
        if (hint?.tell) msg += ` Your phone suggests TinkerBell for PC should be at least ${hint.exe}. If yours is older, check the public prereleases listed in About.`;
      }
      ondone(msg, receivedOf(res, batch.lines.length, batch.tasks?.length ?? 0, msg));
      onclose();
    } catch (e) {
      failure = `Import failed: ${errorText(e)}`;
    }
  }

  function aborted(mode: "all" | "mismatched", decided: Record<string, string>) {
    const p = pending!;
    pending = null;
    if (mode === "all") {
      ondone("Transfer aborted. Nothing was imported. Answer Not yet on the phone.");
      onclose();
      return;
    }
    // Only the undecided pairs are left alone; everything else goes through, with the decisions made so far.
    const all = { ...decided };
    for (const c of p.found) all[c.key] ??= "skip";
    void finish(p.batch, all);
  }

  function close() {
    stop();
    onclose();
  }

  function why(e: unknown): string {
    const name = e instanceof DOMException ? e.name : "";
    if (name === "NotAllowedError" || name === "SecurityError")
      return "TinkerBell may not use the camera. In Windows: Settings, Privacy & security, Camera, allow desktop apps. Then try again.";
    if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera found.";
    if (name === "NotReadableError") return "The camera is in use by another app. Close it and try again.";
    return `The camera could not be started: ${errorText(e)}`;
  }

  onMount(async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch (e) {
      failure = why(e);
      return;
    }
    if (stopped) {
      stop();
      return;
    }
    video.srcObject = stream;
    await video.play().catch(() => {});
    status = "Hold the phone up to the camera.";
    timer = setInterval(scan, 120);
  });
  onDestroy(stop);

  async function scan() {
    if (busy || stopped || !video || video.videoWidth === 0) return;
    busy = true;
    try {
      const w = video.videoWidth;
      const h = video.videoHeight;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(video, 0, 0, w, h);
      const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
      if (!code) return;
      const r = await collector.add(code.data);
      if (r.status === "progress") {
        got = r.got;
        count = r.count;
      } else if (r.status === "error") {
        got = 0;
        count = 0;
        status =
          r.reason === "version"
            ? "This code uses a format this TinkerBell does not know. Check that TinkerBell for PC and the phone app are both up to date."
            : "That code was damaged. Keep the phone up, it tries again.";
      } else if (r.status === "done") {
        got = count = r.count;
        stop();
        if (r.sync) {
          await takeSync(r.sync as SyncMessage);
          return;
        }
        // An older-format batch from a phone that speaks the sync message: Send goes to it from now on.
        if (r.peer) await api.syncNotePeer(r.peer.id, r.peer.name).catch(() => {});
        status = "Checking…";
        // stamp and held: what the phone last got from the laptop, so the import can say when the phone is out of date.
        const batch: PhoneBatch = { lines: r.lines, done: r.done, changes: r.changes, tasks: r.tasks ?? [], stamp: r.stamp ?? null, dbId: r.dbId ?? null, held: r.held ?? [], wins: r.wins ?? [], exe: r.exe ?? null, app: r.app ?? "" };
        const found = await planPhoneBatch(batch);
        seenAt = Object.fromEntries(found.map((c) => [c.key, c.pc_at]));
        if (found.length > 0) pending = { batch, found };
        else await finish(batch, {});
      }
    } catch (e) {
      stop();
      failure = `Import failed: ${errorText(e)}`;
    } finally {
      busy = false;
    }
  }
</script>

{#snippet panel()}
  <header class="d-head"><span class="d-title">Scan phone entries</span></header>
  <div class="scan-view">
    <video bind:this={video} muted playsinline aria-label="Camera"></video>
    {#if failure}<p class="scan-fail">{failure}</p>{/if}
  </div>
  <div class="scan-bar" role="progressbar" aria-label="Codes read" aria-valuemin="0" aria-valuemax={count} aria-valuenow={got}>
    <span style:width={count > 0 ? `${(got / count) * 100}%` : "0%"}></span>
  </div>
  <p class="d-note scan-status">{failure ? "" : status}{!failure && count > 1 ? ` ${got} of ${count} codes.` : ""}</p>
  <canvas bind:this={canvas} hidden></canvas>
  <div class="confirm-btns">
    <button type="button" class="chip" onclick={close}>Close</button>
  </div>
{/snippet}

{#if pending}
  <Decide
    conflicts={pending.found}
    ondone={(d) => { const p = pending!; pending = null; void finish(p.batch, d); }}
    onabort={aborted}
  />
{:else if inline}
  <div class="phone-panel" role="region" aria-label="Scan phone entries">{@render panel()}</div>
{:else}
  <Modal label="Scan phone entries" cls="scan" onclose={close}>
    {@render panel()}
  </Modal>
{/if}
