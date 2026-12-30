<script lang="ts">
  // Notes for one system show only there.
  const isMac = /Mac/.test(navigator.platform);
  const isLinux = /Linux/.test(navigator.platform);

  import { onMount } from "svelte";
  import { api } from "./lib/api";
  import { ms } from "./lib/motion";
  import { dayKey } from "../../phone/snooze.js";
  import logo from "./assets/tinkerbell-large.png";
  import bell from "./assets/tinkerbell.png";
  import spark from "./assets/spark.png";
  import FirstLock from "./FirstLock.svelte";

  // The first-start popup: who TinkerBell and Spark are, in a few short lines and one button.
  // The hotkey is read from the database (through the shell status), never typed in here.
  let keys = $state(["Win", "Y"]);
  // Replay (Help, "Show the welcome tour again"): no question, only a reminder where encryption is managed.
  const replay = (window as unknown as { __tbReplay?: boolean }).__tbReplay === true;
  let lock = $state<"off" | "windows" | "password" | null>(null);
  let windowsOk = $state(false);
  // Intro first; on a first start with encryption off, "But first" asks about it. Then goodbye:
  // the panel shrinks into the fairy, which flutters to the tray, and Spark opens.
  let step = $state<"wait" | "intro" | "first">("wait");
  const asks = $derived(!replay && lock === "off");
  let shrink = $state(false);
  let flying = $state(false);
  let leaving = $state(false);
  let going = false; // goodbye runs once, even on a double click
  let root = $state<HTMLElement>();
  let mark = $state<HTMLElement>();
  let button = $state<HTMLButtonElement>();

  onMount(() => {
    api.status().then((s) => (keys = s.hotkey.split("+"))).catch(() => {});
    api
      .protectionInfo()
      .then((i) => {
        lock = i.protection;
        windowsOk = i.windows_ok;
      })
      .catch(() => {})
      .finally(() => {
        step = "intro";
        queueMicrotask(() => button?.focus());
      });
  });

  function go() {
    if (asks) step = "first";
    else goodbye();
  }

  const wait = (n: number) => new Promise((done) => setTimeout(done, n));

  async function goodbye() {
    if (going) return;
    going = true;
    if (!replay) {
      try {
        await api.welcomeDone();
        // The first Spark is the plain input line: no morning brief on the day of the first start.
        await api.briefAnswer(dayKey(await api.now()), "not_today");
      } catch {
        // A read-only database cannot save it; the popup then returns next start.
      }
    }
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const r = mark?.getBoundingClientRect();
    if (calm || !r || !root) {
      leaving = true;
      await wait(ms() * 1.1);
      api.closeWelcome().catch(() => {});
      return;
    }
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    root.style.setProperty("--lx", `${cx}px`);
    root.style.setProperty("--ly", `${cy}px`);
    shrink = true;
    await wait(ms() * 2.2); // the content fades while the logo starts to shrink (themes)
    flying = true;
    try {
      await api.welcomeFly(cx, cy);
    } catch {
      // Dev server: no window to fly.
      api.closeWelcome().catch(() => {});
    }
  }
</script>

<main class="welcome" class:leaving class:shrink class:flying bind:this={root}>
  <div class="w-drag" data-tauri-drag-region></div>
  <header class="w-head" data-tauri-drag-region>
    <span class="theme-mark mark-84" data-tauri-drag-region bind:this={mark}><img class="w-logo" src={logo} alt="" width="84" height="84" draggable="false" data-tauri-drag-region /></span>
    {#if step === "first"}
      <h1 class="w-step" data-tauri-drag-region>But first…</h1>
      <p class="w-step" data-tauri-drag-region>Do you want to encrypt your to-dos? It is optional.</p>
    {:else}
      <h1 data-tauri-drag-region>This is TinkerBell</h1>
      <p data-tauri-drag-region>and her capture companion Spark, who lives in your tray and catches every to-do.</p>
    {/if}
  </header>

  {#if step === "first"}
    <section class="w-protect w-step"><FirstLock {windowsOk} ondone={goodbye} /></section>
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
      <p><b>Spy mode.</b> The eye in each window hides it from screenshots and screen sharing on supported systems.{#if isLinux} Linux cannot hide windows from capture.{:else if isMac} Newer macOS recorders may ignore capture hiding.{/if}</p>
    </li>
    <li>
      <span class="w-ico"><img src={bell} width="24" height="24" alt="" draggable="false" /><img src={spark} width="24" height="24" alt="" draggable="false" /></span>
      <p><b>Two windows.</b> These buttons switch between <b>TinkerBell</b>, your to-do manager, and <b>Spark</b>, the capture window.</p>
    </li>
    {#if isMac}
      <li><p><b>macOS.</b> Use Cmd+Shift+Y for Spark. Keep TinkerBell Data beside the app when moving it.</p></li>
    {:else if isLinux}
      <li><p><b>Linux shortcut.</b> On Wayland, bind the AppImage command with <b>--spark</b> in your desktop shortcut settings. Keep its data folder beside the AppImage.</p></li>
    {/if}
    <li>
      <span class="w-ico"><span class="help-q demo" aria-hidden="true">?</span></span>
      <p><b>Help for anything.</b> Click the yellow <b>?</b> at the top of Spark or TinkerBell, then the thing you need. Help opens right on it. Help also replays this tour.</p>
    </li>
    <li>
      <span class="w-ico" aria-hidden="true">📎</span>
      <p><b>Files with your tasks.</b> Use Add files, drop a file, or paste a screenshot in the task panel. Preview loads only when you ask; private tasks keep their files hidden until revealed.</p>
    </li>
    <li><p><b>Optional Wi-Fi sync.</b> Enable it on both devices in Settings, then scan the PC pairing QR in Pocket. Linked tasks and files travel encrypted on the same Wi-Fi. QR sync stays available.</p></li>
    {#if lock}
      <li>
        <span class="w-ico">
          <svg viewBox="0 0 12 12" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.2" y="5.4" width="7.6" height="5.2" rx="1"/><path d="M3.9 5.4V3.9a2.1 2.1 0 0 1 4.2 0v1.5"/></svg>
        </span>
        {#if lock === "off" && !replay}
          <p><b>Optional encryption.</b> Your files can be protected with a password or linked to your Windows login. You can change this any time in Settings, under Database.</p>
        {:else if lock === "off"}
          <p><b>Encryption is off.</b> You can turn it on in Settings, under Database, with your Windows login or a password.</p>
        {:else}
          <p><b>Encrypted</b> with your {lock === "windows" ? "Windows login" : "password"}. You can change it in Settings, under Database.</p>
        {/if}
      </li>
    {/if}
  </ul>

  <footer class="w-foot">
    <button type="button" class="w-go" bind:this={button} onclick={go}>Enter Never-forgetagain-Land</button>
  </footer>
  {/if}
</main>
