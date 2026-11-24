<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import qrcode from "../../phone/qr.js";
  import { encodeOutbox } from "../../phone/frames.js";
  import { sendFx } from "./lib/phonefx";
  import { ms } from "./lib/motion";
  import { api, type Outbox } from "./lib/api";

  // Send to phone: shows the tag and person names and the entries tagged ToPhone as QR codes for
  // TinkerBell Pocket's camera. The transfer is one way, so TinkerBell asks afterwards whether the phone
  // got the entries and what to do with them here (docs/phone-capture.md).
  let { onclose, ondone, inline = false }: { onclose: () => void; ondone: (message: string) => void; inline?: boolean } = $props();

  let box = $state<Outbox | null>(null);
  let svg = $state("");
  let info = $state("");
  let failure = $state("");
  let step = $state<"qr" | "confirm">("qr");
  let timer: ReturnType<typeof setInterval> | undefined;

  const entries = $derived(box?.entries ?? []);
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  onMount(async () => {
    try {
      await api.findOrCreateTag("ToPhone"); // the tag exists, so it can be picked and typed
      box = await api.phoneOutbox();
      const { frames } = await encodeOutbox({ ...box, dbId: box.db_id });
      let i = 0;
      const what = `${plural(box.tags.length, "tag")}, ${plural(box.persons.length, "person", "people")}, ${plural(box.entries.length, "entry", "entries")}`;
      const show = () => {
        const q = qrcode(0, "M");
        q.addData(frames[i], "Byte");
        q.make();
        svg = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
        info = `${what} · ` + (frames.length > 1 ? `code ${i + 1} of ${frames.length}, cycling` : "one code");
        i = (i + 1) % frames.length;
      };
      show();
      if (inline) setTimeout(() => sendFx(box!.entries.map((e) => e.text)), ms() * 0.75); // once the code is fading in
      if (frames.length > 1) timer = setInterval(show, 300);
    } catch (e) {
      failure = `Could not prepare the codes: ${e instanceof Error ? e.message : String(e)}`;
    }
  });
  onDestroy(() => clearInterval(timer));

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
        : `${plural(n, "entry", "entries")} marked as sent. They stay here, the ToPhone tag is off.`;
      ondone(changed > 0 ? `${base} ${plural(changed, "entry", "entries")} changed here after the code was made: left as it is, send again.` : base);
    } catch (e) {
      ondone(`Could not update the entries: ${e instanceof Error ? e.message : String(e)}`);
    }
    onclose();
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), onclose())} />

{#snippet panel()}
  <header class="d-head"><span class="d-title">Send to phone</span></header>
  {#if step === "qr"}
    <div class="qr-view" aria-hidden="true">{@html svg}</div>
    <p class="d-note qr-info">{failure || info}</p>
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
  <div class="modal-back" role="presentation" onclick={onclose}>
    <div class="modal sendphone" role="dialog" aria-modal="true" aria-label="Send to phone" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
      {@render panel()}
    </div>
  </div>
{/if}
