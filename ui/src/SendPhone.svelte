<script lang="ts">
  import { errorText } from "./lib/errors";
  import { onDestroy, onMount } from "svelte";
  import Modal from "./Modal.svelte";
  import qrcode from "../../phone/qr.js";
  import { encodeOutbox, encodeMessage } from "../../phone/frames.js";
  import { statusLine } from "../../phone/sync.js";
  import { sendFx } from "./lib/phonefx";
  import { ms } from "./lib/motion";
  import { api, type Outbox, type SyncPeer } from "./lib/api";

  // Send to phone: shows the ToPhone tasks and your tag and person names as QR codes for TinkerBell Pocket's camera.
  // A phone that speaks the sync message (it announced itself in an earlier transfer) gets one complete, one-way
  // message: no receipt, no question afterwards, Close ends it (PF3). An older phone gets the old codes, and
  // TinkerBell asks afterwards whether it got the entries (docs/phone-capture.md).
  let { onclose, ondone, inline = false }: { onclose: () => void; ondone: (message: string) => void; inline?: boolean } = $props();

  let box = $state<Outbox | null>(null);
  let svg = $state("");
  let info = $state("");
  let failure = $state("");
  let step = $state<"qr" | "confirm">("qr");
  // The sync message goes to a phone that speaks it; `sent` is what the message carries, `peer` the status line.
  let sent = $state<{ count: number; titles: string[] } | null>(null);
  let peer = $state<SyncPeer | null>(null);
  const line = $derived(peer ? statusLine(peer.name, peer.last_sent, peer.last_received, Math.floor(Date.now() / 1000)) : "");
  let timer: ReturnType<typeof setInterval> | undefined;

  const entries = $derived(box?.entries ?? []);
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  onMount(async () => {
    try {
      await api.findOrCreateTag("ToPhone"); // the tag exists, so it can be picked and typed
      const to = await api.syncPeer();
      let frames: string[];
      let what: string;
      let texts: string[];
      if (to) {
        const { message } = await api.syncSend(to.id);
        frames = (await encodeMessage(message)).frames;
        sent = { count: message.entries.length, titles: message.entries.map((e) => e.fields.text) };
        peer = await api.syncPeer();
        what = plural(sent.count, "task");
        texts = sent.titles;
      } else {
        box = await api.phoneOutbox();
        const me = await api.syncDevice();
        frames = (await encodeOutbox({ ...box, dbId: box.db_id, pc: box.version, me })).frames;
        what = `${plural(box.tags.length, "tag")}, ${plural(box.persons.length, "person", "people")}, ${plural(box.entries.length, "entry", "entries")}`;
        texts = box.entries.map((e) => e.text);
      }
      let i = 0;
      const show = () => {
        const q = qrcode(0, "M");
        q.addData(frames[i], "Byte");
        q.make();
        svg = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
        info = `${what} · ` + (frames.length > 1 ? `code ${i + 1} of ${frames.length}, cycling` : "one code");
        i = (i + 1) % frames.length;
      };
      show();
      if (inline) setTimeout(() => sendFx(texts), ms() * 0.75); // once the code is fading in
      if (frames.length > 1) timer = setInterval(show, 300);
    } catch (e) {
      failure = `Could not prepare the codes: ${errorText(e)}`;
    }
  });
  onDestroy(() => clearInterval(timer));

  function closeSent() {
    clearInterval(timer);
    if (sent) ondone(`Sent ${plural(sent.count, "task")} to ${peer?.name || "the phone"}.`);
    onclose();
  }

  function done() {
    clearInterval(timer);
    if (entries.length > 0) step = "confirm";
    else onclose();
  }

  async function confirm(remove: boolean) {
    const items = entries.map((e) => ({ id: e.id, modified: e.modified }));
    try {
      const { confirmed: n, changed_since: changed } = await api.phoneConfirm(items, remove);
      const base = remove
        ? `${plural(n, "entry", "entries")} deleted here. They are in Deleted if you need them back.`
        : `${plural(n, "entry", "entries")} marked as sent. They stay here and keep the ToPhone tag.`;
      ondone(changed > 0 ? `${base} ${plural(changed, "entry", "entries")} changed here after the code was made: left as it is, send again.` : base);
    } catch (e) {
      ondone(`Could not update the entries: ${errorText(e)}`);
    }
    onclose();
  }
</script>

{#snippet panel()}
  <header class="d-head"><span class="d-title">Send to phone</span></header>
  {#if step === "qr"}
    <div class="qr-view" aria-hidden="true">{@html svg}</div>
    <p class="d-note qr-info">{failure || info}</p>
    {#if sent}
      <div class="count-box">
        <span class="count-label">Sending</span>
        <b class="count-big">{plural(sent.count, "task")}</b>
        <span class="count-hint">{sent.count > 0 ? "Nothing to confirm. Close it when the phone has read the codes." : "Nothing new. The codes still tell the phone what this PC holds."}</span>
      </div>
      <p class="d-note qr-how">Phone: TinkerBell Pocket, Get from PC, point the camera here.</p>
      {#if line}<p class="d-note sync-line">{line}</p>{/if}
      <div class="confirm-btns qr-btns">
        <button type="button" class="chip on" onclick={closeSent}>Close</button>
      </div>
    {:else}
    {#if box}
      <div class="count-box">
        <span class="count-label">Sending</span>
        <b class="count-big">{plural(entries.length, "entry", "entries")}</b>
        <span class="count-hint">The phone answers Received with the same number.</span>
      </div>
    {/if}
    {#if box && box.private_skipped > 0}
      <p class="d-note">{plural(box.private_skipped, "private entry", "private entries")} not sent. Settings, Privacy turns this on.</p>
    {/if}
    <p class="d-note qr-how">Phone: TinkerBell Pocket, Get from PC, point the camera here.</p>
    <div class="confirm-btns qr-btns">
      <button type="button" class="chip" onclick={onclose}>Close</button>
      <button type="button" class="chip on" onclick={done} disabled={!box}>Done</button>
    </div>
    {/if}
  {:else}
    <p class="d-note">Did the phone get {plural(entries.length, "entry", "entries")}? It should say <b>Received: {plural(entries.length, "entry", "entries")}</b>.</p>
    <div class="confirm-btns">
      <button type="button" class="chip" onclick={onclose}>Not yet</button>
      <button type="button" class="chip" onclick={() => confirm(false)}>Yes, keep them here</button>
      <button type="button" class="chip on" onclick={() => confirm(true)}>Yes, delete them here</button>
    </div>
  {/if}
{/snippet}

{#if inline}
  <div class="phone-panel" role="region" aria-label="Send to phone">{@render panel()}</div>
{:else}
  <Modal label="Send to phone" cls="sendphone" {onclose}>
    {@render panel()}
  </Modal>
{/if}
