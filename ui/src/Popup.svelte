<script lang="ts">
  import { onMount, tick } from "svelte";
  import { api, onListItems, type ListItem, type ListKind } from "./lib/api";
  import { ms } from "./lib/motion";
  import { dayKey, endOfDay, SOON_DAYS } from "../../phone/snooze.js";
  import type { BriefAnswer } from "./lib/api";

  // Spark's full tag or person list, in its own small window above Spark. The window never takes
  // focus, so typing stays in Spark's line. Spark sends the items; a click goes back to Spark.
  // The same window carries the morning brief: it slides out of Spark's top edge and slides back in.
  let kind = $state<ListKind>("tags");
  let items = $state<ListItem[]>([]);
  let box: HTMLDivElement | undefined = $state();
  // The list box fades in once the window is placed, and fades out before the window hides.
  let listShown = $state(false);
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  // Morning brief
  let brief = $state<"out" | "in" | "gone">("gone"); // "out": sliding out of Spark, "in": sliding back in
  let briefBox: HTMLDivElement | undefined = $state();
  let shown = $state(false); // false until the window is placed, so the slide starts when it is visible
  let counts = $state<{ due: number; added: number; soon: number; untouched: number } | null>(null);

  onMount(() => {
    // The window is see-through so the brief can slide: only the box itself is drawn.
    document.documentElement.classList.add("pop-page");
  });

  async function loadCounts() {
    try {
      const now = await api.now();
      const b = await api.brief(endOfDay(now), endOfDay(now, SOON_DAYS));
      counts = { due: b.due.length, added: b.added.length, soon: b.soon.length, untouched: b.untouched.length };
    } catch {
      // The line keeps its height without numbers.
    }
  }

  async function showBrief() {
    kind = "brief";
    const again = brief === "out";
    if (!again) {
      shown = false;
      brief = "out";
      void loadCounts();
    }
    await tick();
    if (briefBox) {
      // The window starts list-sized (narrow). At that width the text wraps and the height comes out
      // wrong, so widen it to Spark's width first, wait until the page has that width, then measure.
      await api.listPlace(briefHeight, true).catch(() => {});
      await widthSettled();
      await tick();
      briefHeight = briefBox.scrollHeight + 2;
      // Sized and shown at its true height; the card then slides out of Spark's top edge.
      await api.listPlace(briefHeight, true).catch(() => {});
    }
    shown = true;
  }

  // Height of the brief card from the last time, a good first guess before it is measured.
  let briefHeight = 130;

  /** Resolves once the page is wider than the narrow list popup (the shell resized the window), or after 400 ms. */
  function widthSettled(): Promise<void> {
    const start = performance.now();
    return new Promise((done) => {
      const check = () => {
        if (window.innerWidth > 400 || performance.now() - start > 400) done();
        else requestAnimationFrame(check);
      };
      check();
    });
  }

  /** Slide back in, then hide the window. */
  function hideBrief(): Promise<void> {
    if (brief !== "out") return Promise.resolve();
    brief = "in";
    return new Promise((done) =>
      setTimeout(() => {
        brief = "gone";
        api.listClose().catch(() => {});
        done();
      }, ms()),
    );
  }

  /** Fade the list box out, then hide the window. A new list or the brief arriving meanwhile cancels the hide. */
  function hideList(): Promise<void> {
    if (!listShown) {
      api.listClose().catch(() => {});
      return Promise.resolve();
    }
    listShown = false;
    return new Promise((done) => {
      hideTimer = setTimeout(() => {
        hideTimer = undefined;
        api.listClose().catch(() => {});
        done();
      }, ms());
    });
  }

  async function answer(a: BriefAnswer) {
    const closing = hideBrief();
    await api.briefAnswer(dayKey(await api.now()), a);
    if (a === "yes") {
      await api.gotoSet("brief");
      await api.openMain();
    }
    await closing;
    api.listPick("brief", 0).catch(() => {});
  }

  onListItems(async (p) => {
    const hiding = hideTimer !== undefined;
    clearTimeout(hideTimer);
    hideTimer = undefined;
    if (p.kind === "brief") {
      listShown = false;
      return showBrief();
    }
    if (p.kind === "close") return hideBrief();
    if (p.kind === "close-list") return brief === "gone" ? hideList() : undefined;
    brief = "gone";
    kind = p.kind;
    items = p.items;
    // A list already on screen (or still fading out) just changes; a new one fades in once it is placed.
    const fresh = !listShown && !hiding;
    await tick();
    // The shell sizes the window to the content and shows it, so it never flashes at a wrong size.
    if (box) await api.listPlace(box.scrollHeight + 2).catch(() => {});
    if (fresh) requestAnimationFrame(() => (listShown = true));
    else listShown = true;
  });
</script>

{#if brief !== "gone"}
  <!-- The window is exactly as big as the card. The card is pushed down behind Spark's top edge
       (the bottom of this window) and slides up, and back, so it reads as an extension of Spark. -->
  <div class="brief-pop" class:pre={!shown} class:closing={brief === "in"} bind:this={briefBox} data-help="brief" role="region" aria-label="Morning brief" style:--slide={`${ms()}ms`}>
    <div class="bc-head">
      <p class="bc-title">Morning brief now?</p>
      <p class="bc-sub">
        {#if counts}
          <span><b>{counts.due}</b> due</span><span><b>{counts.added}</b> added</span><span><b>{counts.soon}</b> soon</span><span><b>{counts.untouched}</b> untouched</span>
        {:else}&nbsp;{/if}
      </p>
    </div>
    <div class="bc-actions">
      <button type="button" class="bc-btn bc-yes" onmousedown={(e) => e.preventDefault()} onclick={() => answer("yes")}>Yes, show it now</button>
      <button type="button" class="bc-btn" onmousedown={(e) => e.preventDefault()} onclick={() => answer("snooze")}>Snooze</button>
      <button type="button" class="bc-btn" onmousedown={(e) => e.preventDefault()} onclick={() => answer("not_today")}>Not today</button>
    </div>
  </div>
{:else}
  <div class="list-box" class:shown={listShown} bind:this={box} role="listbox" aria-label={kind === "tags" ? "All tags" : kind === "persons" ? "All people" : "More"}>
    {#each items as it (it.id)}
      <button type="button" class="chip {kind === 'tags' ? 'tagchip' : kind === 'persons' ? 'personchip' : 'smart'}" class:on={it.on} class:create={it.id === -1} style:--tag-color={it.color ?? undefined} onmousedown={(e) => e.preventDefault()} onclick={() => api.listPick(kind, it.id)}>{it.name}</button>
    {:else}
      <span class="info">{kind === "tags" ? "No tags yet" : "No people yet"}</span>
    {/each}
  </div>
{/if}
