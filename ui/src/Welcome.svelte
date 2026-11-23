<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./lib/api";
  import logo from "./assets/tinkerbell-large.png";
  import bell from "./assets/tinkerbell.png";
  import spark from "./assets/spark.png";
  import Protection from "./Protection.svelte";

  // The first-start popup: who TinkerBell and Spark are, in a few short lines and one button.
  // The hotkey is read from the database (through the shell status), never typed in here.
  let keys = $state(["Win", "Y"]);
  let leaving = $state(false);
  // Replay (Help, "Show the welcome tour again"): no question, only a reminder where encryption is managed.
  const replay = (window as unknown as { __tbReplay?: boolean }).__tbReplay === true;
  let lock = $state<"off" | "windows" | "password" | null>(null);
  // Intro first, then the optional encryption question. The question is skipped on replay,
  // when the database is encrypted already, or when encryption is not available (dev server).
  let step = $state<"wait" | "intro" | "protect">("wait");
  const asks = $derived(!replay && lock === "off");
  let button = $state<HTMLButtonElement>();

  onMount(() => {
    api.status().then((s) => (keys = s.hotkey.split("+"))).catch(() => {});
    api
      .protectionInfo()
      .then((i) => {
        lock = i.protection;
        step = "intro";
        queueMicrotask(() => button?.focus());
      })
      .catch(() => (step = "intro"));
  });

  function next() {
    if (asks) step = "protect";
    else enter();
  }

  async function enter() {
    if (leaving) return;
    leaving = true; // fades out first, then the window closes
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    await new Promise((done) => setTimeout(done, calm ? 0 : 220));
    try {
      if (!replay) await api.welcomeDone();
    } catch {
      // A read-only database cannot save it; the popup then returns next start.
    }
    try {
      await api.closeWelcome();
    } catch {
      // Not in the real shell (dev server): nothing to close.
    }
  }
</script>

<main class="welcome" class:leaving>
  <div class="w-drag" data-tauri-drag-region></div>
  <header class="w-head" data-tauri-drag-region>
    <span class="theme-mark mark-84" data-tauri-drag-region><img class="w-logo" src={logo} alt="" width="84" height="84" draggable="false" data-tauri-drag-region /></span>
    {#if step === "protect"}
      <h1 data-tauri-drag-region>Encrypt your to-dos?</h1>
      <p data-tauri-drag-region>One last question.</p>
    {:else}
      <h1 data-tauri-drag-region>This is TinkerBell</h1>
      <p data-tauri-drag-region>and her capture companion Spark, who lives in your tray and catches every to-do.</p>
    {/if}
  </header>

  {#if step === "protect"}
    <section class="w-protect"><Protection first onfinished={enter} /></section>
  {:else if step === "intro"}

  <ul class="w-list">
    <li>
      <span class="w-ico keys">{#each keys as key, i}{#if i}<i>+</i>{/if}<kbd>{key}</kbd>{/each}</span>
      <p><b>Press it anywhere.</b> Spark opens on top of everything and you can type away.</p>
    </li>
    <li>
      <span class="w-ico keys"><kbd>Enter</kbd><kbd>Esc</kbd></span>
      <p><b>Enter</b> saves the to-do. <b>Esc</b> takes you back to the window you came from.</p>
    </li>
    <li>
      <span class="w-ico">
        <svg viewBox="0 0 12 12" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 6s1.8-3.2 5-3.2S11 6 11 6s-1.8 3.2-5 3.2S1 6 1 6z"/><circle cx="6" cy="6" r="1.4"/></svg>
      </span>
      <p><b>Spy mode.</b> The eye in each window hides it from screenshots and screen sharing.</p>
    </li>
    <li>
      <span class="w-ico"><img src={bell} width="24" height="24" alt="" draggable="false" /><img src={spark} width="24" height="24" alt="" draggable="false" /></span>
      <p><b>Two windows.</b> These buttons switch between <b>TinkerBell</b>, your to-do manager, and <b>Spark</b>, the capture window.</p>
    </li>
    <li>
      <span class="w-ico"><span class="help-q demo" aria-hidden="true">?</span></span>
      <p><b>Help for anything.</b> Click the yellow <b>?</b> at the top of Spark or TinkerBell, then the thing you need. Help opens right on it. Help also replays this tour.</p>
    </li>
    {#if replay && lock}
      <li>
        <span class="w-ico">
          <svg viewBox="0 0 12 12" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.2" y="5.4" width="7.6" height="5.2" rx="1"/><path d="M3.9 5.4V3.9a2.1 2.1 0 0 1 4.2 0v1.5"/></svg>
        </span>
        {#if lock === "off"}
          <p><b>Encryption is off.</b> Settings, Database turns it on with your Windows login or a password.</p>
        {:else}
          <p><b>Encrypted</b> with your {lock === "windows" ? "Windows login" : "password"}. Settings, Database changes it.</p>
        {/if}
      </li>
    {/if}
  </ul>

  <footer class="w-foot">
    <button type="button" class="w-go" bind:this={button} onclick={next}>{asks ? "Next" : "Enter Never-forgetagain-Land"}</button>
  </footer>
  {/if}
</main>
