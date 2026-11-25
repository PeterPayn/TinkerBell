<script lang="ts">
  import { errorText } from "./lib/errors";
  import { fade, slide } from "svelte/transition";
  import { ms } from "./lib/motion";
  import { api, type ProtectMode } from "./lib/api";

  // Welcome, "But first": optional encryption, three large choices. The picked one turns yellow,
  // the others go passive (colour only, nothing moves). Not now is the default.
  // Windows login encrypts right away; a password goes through its small form. Both then show the
  // recovery key once. `ondone` fires when the user is through (or chose Not now).
  let { windowsOk = false, ondone }: { windowsOk?: boolean; ondone: () => void } = $props();

  type Choice = "windows" | "password" | "later";
  let choice = $state<Choice>("later");
  let pw = $state("");
  let pw2 = $state("");
  let busy = $state(false);
  let message = $state("");
  let recovery = $state("");
  let saved = $state(false);
  let copied = $state(false);
  let first = $state<HTMLInputElement>();

  const locked = $derived(recovery !== "");
  const mismatch = $derived(pw !== pw2 ? "The two passwords differ." : pw.length < 8 ? "At least 8 characters." : "");

  async function enable(mode: ProtectMode) {
    busy = true;
    message = "";
    try {
      recovery = await api.protectDatabase(mode, mode === "password" ? pw : null);
      saved = false;
      copied = false;
    } catch (e) {
      message = errorText(e);
    } finally {
      busy = false;
    }
  }

  function pick(c: Choice) {
    if (busy || locked) return;
    const again = c === choice;
    choice = c;
    message = "";
    if (c === "later") {
      // Let the colour change show before the popup says goodbye.
      setTimeout(ondone, again ? 0 : ms() * 1.6);
    } else if (c === "windows") {
      enable("windows");
    } else {
      queueMicrotask(() => first?.focus());
    }
  }

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(recovery);
      copied = true;
    } catch {
      copied = false;
    }
  }

  async function finish() {
    try {
      await api.removePlainBackups(); // a fresh database has none; harmless
    } catch {
      // Nothing to clean up is fine.
    }
    ondone();
  }
</script>

<p class="d-note">TinkerBell can encrypt its files with a password or link them to your Windows login. Then nobody else can read them. Settings, Database changes this any time.</p>

<div class="lock-first">
  {#if windowsOk}
    <button type="button" class="w-big" class:on={choice === "windows"} disabled={busy || (locked && choice !== "windows")} onclick={() => pick("windows")}>Link to my Windows login</button>
  {/if}
  <button type="button" class="w-big" class:on={choice === "password"} disabled={busy || (locked && choice !== "password")} onclick={() => pick("password")}>Use a password…</button>
  <button type="button" class="w-big" class:on={choice === "later"} disabled={busy || locked} onclick={() => pick("later")}>Not now</button>
</div>

{#if locked}
  <div class="lock-pane" transition:slide={{ duration: ms() }}>
    <p class="d-note">Your recovery key opens the files if you forget the password. Save it somewhere safe. It is shown only once.</p>
    <p class="db-path recovery-key">{recovery}</p>
    <div class="db-actions">
      <button type="button" class="chip" onclick={copyKey}>{copied ? "Copied" : "Copy"}</button>
    </div>
    <label class="lock-check"><input type="checkbox" bind:checked={saved} /> I saved the recovery key</label>
    <button type="button" class="w-big" class:on={saved} disabled={!saved} onclick={finish}>Done</button>
  </div>
{:else if choice === "password"}
  <div class="lock-pane" transition:slide={{ duration: ms() }}>
    <form class="lock-form" onsubmit={(e) => { e.preventDefault(); if (!mismatch && !busy) enable("password"); }}>
      <input class="lock-input" type="password" autocomplete="new-password" placeholder="Password" bind:value={pw} bind:this={first} aria-label="Password" />
      <input class="lock-input" type="password" autocomplete="new-password" placeholder="Repeat password" bind:value={pw2} aria-label="Repeat password" />
      <p class="d-note lock-hint">{pw || pw2 ? mismatch || "Good." : "At least 8 characters, typed twice."}</p>
      <button type="submit" class="w-big" class:on={!mismatch} disabled={busy || !!mismatch}>Encrypt with this password</button>
    </form>
  </div>
{/if}
{#if message}<p class="db-msg db-fail" role="status" transition:fade={{ duration: ms() }}>{message}</p>{/if}
