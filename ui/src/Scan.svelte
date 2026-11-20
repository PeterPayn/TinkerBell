<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import jsQR from "jsqr";
  import { FrameCollector } from "../../phone/frames.js";
  import { importMessage, importPhoneLines } from "./lib/phoneimport";

  // Scan from phone: the webcam reads the QR codes that Pocket Spark shows, collects the frames,
  // and imports the lines when the batch is complete. The camera is off as soon as it is done or closed.
  let { onclose, ondone }: { onclose: () => void; ondone: (message: string) => void } = $props();

  let video: HTMLVideoElement;
  let canvas: HTMLCanvasElement;
  let status = $state("Starting the camera…");
  let got = $state(0);
  let count = $state(0);
  let failure = $state("");
  let stream: MediaStream | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;
  let busy = false;
  const collector = new FrameCollector();

  function stop() {
    stopped = true;
    clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    if (video) video.srcObject = null;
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
    return `The camera could not be started: ${e instanceof Error ? e.message : String(e)}`;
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
        status = "That code was damaged. Keep the phone up, it tries again.";
      } else if (r.status === "done") {
        got = count = r.count;
        stop();
        status = "Importing…";
        ondone(importMessage(await importPhoneLines(r.lines, r.done, r.changes)));
        onclose();
      }
    } catch (e) {
      stop();
      failure = `Import failed: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), close())} />

<div class="modal-back" role="presentation" onclick={close}>
  <div class="modal scan" role="dialog" aria-modal="true" aria-label="Scan from phone" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
    <header class="d-head"><span class="d-title">Scan from phone</span></header>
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
  </div>
</div>
