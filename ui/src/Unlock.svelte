<script lang="ts">
  import { errorText } from "./lib/errors";
  import { onMount } from "svelte";
  import { api } from "./lib/api";
  import logo from "./assets/tinkerbell-large.png";

  // Shown at start when the database is protected and the Windows login did not open it.
  // The rest of the app starts after a successful unlock.
  let secret = $state("");
  let recovery = $state(false);
  let message = $state("");
  let busy = $state(false);
  let field = $state<HTMLInputElement>();

  onMount(() => field?.focus());

  async function unlock(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !secret.trim()) return;
    busy = true;
    message = "";
    try {
      await api.unlockStart(recovery ? "recovery" : "password", secret);
    } catch (e) {
      message = errorText(e);
      busy = false;
      field?.select();
    }
  }

  function toggle() {
    recovery = !recovery;
    secret = "";
    message = "";
    field?.focus();
  }
</script>

<main class="unlock" data-tauri-drag-region>
  <span class="theme-mark mark-64" data-tauri-drag-region><img class="w-logo" src={logo} alt="" width="64" height="64" draggable="false" /></span>
  <h1>TinkerBell is locked</h1>
  <form onsubmit={unlock}>
    <label for="unlock-secret">{recovery ? "Recovery key" : "Password"}</label>
    <input id="unlock-secret" class="lock-input" class:mono={recovery} type={recovery ? "text" : "password"} autocomplete="off" spellcheck="false" bind:this={field} bind:value={secret} disabled={busy} />
    {#if message}<p class="db-msg db-fail" role="alert">{message}</p>{/if}
    <div class="confirm-btns">
      <button type="button" class="chip" onclick={toggle} disabled={busy}>{recovery ? "Use password" : "Forgot password?"}</button>
      <button type="submit" class="chip on" disabled={busy || !secret.trim()}>Unlock</button>
    </div>
  </form>
</main>
