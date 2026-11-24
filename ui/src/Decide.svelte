<script lang="ts">
  import { onMount } from "svelte";
  import { ms } from "./lib/motion";
  import Modal from "./Modal.svelte";
  import type { PhoneConflict, PhoneVersion } from "./lib/api";

  // Decide popup (P16): tasks that changed on both the laptop and the phone, side by side.
  // The whole card is the button. A pick: the other card fades, the chosen one blings, glides to the
  // middle and fades up the way Spark's saved text does; then the next pair moves up.
  let {
    conflicts,
    ondone,
    onabort,
  }: {
    conflicts: PhoneConflict[];
    /** Every pair is decided. */
    ondone: (decisions: Record<string, string>) => void;
    /** `all`: nothing is imported. `mismatched`: only the undecided pairs are left alone. */
    onabort: (mode: "all" | "mismatched", decisions: Record<string, string>) => void;
  } = $props();

  type Phase = "idle" | "wait" | "bling" | "move" | "lock" | "collapse" | "gone";
  // Phase times follow the CSS in the themes (multiples of --fade); 0 under reduced motion, so a pick settles at once.
  const fade = ms();
  const BLING = fade * 1.4;
  const MOVE = fade * 1.4;
  const LOCK = fade * 2.25; // the same time as Spark's saved-text ghost
  const COLLAPSE = fade * 1.2;

  let phase = $state<Record<string, Phase>>({});
  let side = $state<Record<string, "pc" | "phone">>({});
  let asking = $state(false);
  let leaving = $state(false);
  let root = $state<HTMLElement | undefined>();
  const decisions: Record<string, string> = {};
  const left = $derived(conflicts.filter((c) => phase[c.key] !== "gone").length);

  const WHO = ["pc", "phone"] as const;
  const STATE_NAME: Record<string, string> = { open: "Open", waiting: "Waiting", done: "Done", dropped: "Deleted" };

  function when(sec: number): string {
    if (!sec) return "";
    return new Date(sec * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  const words = (t: string) => t.split(/\s+/).filter(Boolean);

  /** Word diff: true marks a word that is not part of the common run. */
  function diffMask(a: string[], b: string[]): [boolean[], boolean[]] {
    const n = a.length;
    const m = b.length;
    const t: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    const ma = new Array(n).fill(true);
    const mb = new Array(m).fill(true);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { ma[i++] = false; mb[j++] = false; }
      else if (t[i + 1][j] >= t[i][j + 1]) i++;
      else j++;
    }
    return [ma, mb];
  }

  function marked(mine: string, other: string): { t: string; hit: boolean }[] {
    const a = words(mine);
    const [m] = diffMask(a, words(other));
    return a.map((t, i) => ({ t, hit: m[i] }));
  }

  /** The small facts under the title: only those that matter for this pair. Highlighted where the two sides differ. */
  function chips(v: PhoneVersion, o: PhoneVersion): { text: string; hit: boolean }[] {
    const out = [{ text: STATE_NAME[v.state] ?? v.state, hit: v.state !== o.state }];
    if (v.important || o.important) out.push({ text: v.important ? "★ Important" : "not important", hit: v.important !== o.important });
    if (v.snooze || o.snooze) out.push({ text: v.snooze ? `snoozed until ${when(v.snooze)}` : "no snooze", hit: v.snooze !== o.snooze });
    return out;
  }

  function pick(key: string, which: "pc" | "phone", delay = 0) {
    if (side[key]) return;
    side[key] = which;
    phase[key] = "wait";
    decisions[key] = which;
    const to = (ms: number, p: Phase) => setTimeout(() => (phase[key] = p), delay + ms);
    setTimeout(() => {
      // The chosen card glides to the middle of its pair: half a card plus half the gap.
      const pair = root?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
      const card = pair?.querySelector<HTMLElement>(".dside");
      if (pair && card) {
        const gap = parseFloat(getComputedStyle(pair).columnGap) || 12;
        const dx = (card.offsetWidth + gap) / 2;
        pair.style.setProperty("--mx", `${which === "pc" ? dx : -dx}px`);
      }
      phase[key] = "bling";
    }, delay);
    to(BLING, "move");
    to(BLING + MOVE, "lock");
    to(BLING + MOVE + LOCK, "collapse");
    setTimeout(() => {
      phase[key] = "gone";
      if (left === 0) finish();
    }, delay + BLING + MOVE + LOCK + COLLAPSE);
  }

  function finish() {
    leaving = true;
    setTimeout(() => ondone({ ...decisions }), fade * 1.1); // after the modal's fade-out
  }

  /** One of the three bulk buttons. The pairs animate in a short stagger. */
  function all(which: "pc" | "phone" | "latest") {
    conflicts
      .filter((c) => !side[c.key])
      .forEach((c, i) => pick(c.key, which === "latest" ? (c.phone_at > c.pc_at ? "phone" : "pc") : which, Math.min(i, 24) * fade * 0.35));
  }

  onMount(() => root?.querySelector<HTMLElement>(".dside")?.focus());
</script>

<!-- A transfer must be answered: Esc asks to abort, the backdrop does nothing. -->
<Modal label="Decide" cls="decide" {leaving} backdropClose={false} focus=".dside" onclose={() => (asking = !asking)}>
  <div class="decide-body" bind:this={root} style="display: contents">
    <header class="d-head decide-head">
      <span class="d-title">Changed on both sides</span>
      <span class="decide-count">{left} left</span>
      <button type="button" class="chip" onclick={() => (asking = true)}>Abort…</button>
    </header>
    <p class="d-note">Click the version to keep. The other one is replaced.</p>

    <div class="decide-top">
      <button type="button" class="chip" onclick={() => all("pc")}>Keep all PC</button>
      <button type="button" class="chip" onclick={() => all("latest")}>Keep all latest</button>
      <button type="button" class="chip" onclick={() => all("phone")}>Keep all phone</button>
    </div>

    <div class="dlist">
      {#each conflicts as c, i (c.key)}
        {#if phase[c.key] !== "gone"}
          {@const ph = phase[c.key] ?? "idle"}
          <div class="dwrap" class:collapse={ph === "collapse"}>
            <div class="dinner">
              <div class="dpair p-{ph}" class:in={ph === "idle" || ph === "wait"} data-key={c.key} style:--i={Math.min(i, 12)}>
                {#each WHO as who (who)}
                  {@const mine = who === "pc" ? c.pc : c.phone}
                  {@const other = who === "pc" ? c.phone : c.pc}
                  {@const at = who === "pc" ? c.pc_at : c.phone_at}
                  {@const newer = (who === "pc" ? c.pc_at : c.phone_at) > (who === "pc" ? c.phone_at : c.pc_at)}
                  <button
                    type="button"
                    class="dside"
                    class:win={side[c.key] === who}
                    class:lose={side[c.key] && side[c.key] !== who}
                    disabled={!!side[c.key]}
                    aria-label={`Keep the ${who === "pc" ? "PC" : "phone"} version: ${mine.text}`}
                    onclick={() => pick(c.key, who)}
                  >
                    <span class="dmeta">
                      <span class="dwho">{who === "pc" ? "PC" : "Phone"}</span>
                      <span class="dwhen">{when(at)}</span>
                      {#if newer}<span class="dnew">newer</span>{/if}
                    </span>
                    <span class="dtitle">{#each marked(mine.text, other.text) as w, k (k)}{#if w.hit}<mark>{w.t}</mark>{:else}{w.t}{/if}{" "}{/each}</span>
                    <span class="dchips">
                      {#each chips(mine, other) as ch (ch.text)}<span class="dchip" class:hit={ch.hit}>{ch.text}</span>{/each}
                    </span>
                    {#if mine.note || other.note}
                      <span class="dnote" class:hit={mine.note !== other.note}>
                        {#if mine.note}{#each marked(mine.note, other.note) as w, k (k)}{#if w.hit}<mark>{w.t}</mark>{:else}{w.t}{/if}{" "}{/each}{:else}no note{/if}
                      </span>
                    {/if}
                  </button>
                {/each}
              </div>
            </div>
          </div>
        {/if}
      {/each}
    </div>

    {#if asking}
      <div class="decide-ask" role="alertdialog" aria-label="Abort">
        <p>Stop the transfer?</p>
        <button type="button" class="chip" onclick={() => onabort("all", {})}>Abort full transfer</button>
        <button type="button" class="chip" onclick={() => onabort("mismatched", { ...decisions })}>Abort only mismatched tasks</button>
        <button type="button" class="chip" onclick={() => (asking = false)}>Back</button>
      </div>
    {/if}
  </div>
</Modal>
