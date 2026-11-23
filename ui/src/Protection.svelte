<script lang="ts">
  import { onMount } from "svelte";
  import { api, type ProtectMode, type ProtectionInfo } from "./lib/api";

  // Optional database encryption (V2): off, Windows login or password; a recovery key opens it if the password is lost.
  // `first`: the first-start question in the Welcome popup (no heading; "Not now" leaves; `onfinished` fires when done).
  let { first = false, onfinished }: { first?: boolean; onfinished?: () => void } = $props();
  let info = $state<ProtectionInfo | null>(null);
  let form = $state<"" | "enable-password" | "new-password" | "turn-off">("");
  let pw = $state("");
  let pw2 = $state("");
  let message = $state("");
  let failed = $state(false);
  let busy = $state(false);
  let recovery = $state("");
  let saved = $state(false);
  let copied = $state(false);

  onMount(refresh);

  async function refresh() {
    try {
      info = await api.protectionInfo();
    } catch {
      info = null; // dev server: no protection there
    }
  }

  function reset() {
    form = "";
    pw = "";
    pw2 = "";
  }

  async function run(action: () => Promise<string | null>) {
    busy = true;
    message = "";
    failed = false;
    try {
      const done = await action();
      if (done) message = done;
      reset();
      await refresh();
    } catch (e) {
      message = String(e);
      failed = true;
    } finally {
      busy = false;
    }
  }

  const mismatch = $derived(pw !== pw2 ? "The two passwords differ." : pw.length < 8 ? "At least 8 characters." : "");

  const enable = (mode: ProtectMode) =>
    run(async () => {
      recovery = await api.protectDatabase(mode, mode === "password" ? pw : null);
      saved = false;
      copied = false;
      return null;
    });

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(recovery);
      copied = true;
    } catch {
      copied = false;
    }
  }

  async function finish() {
    recovery = "";
    await run(async () => {
      const n = await api.removePlainBackups();
      return n ? `Protected. ${n} old unprotected backup${n === 1 ? "" : "s"} deleted.` : "Protected.";
    });
    if (!failed) onfinished?.();
  }
</script>

<div data-help="protection">
  {#if !first}<h2 class="brief-h">Protection</h2>{/if}
  {#if recovery}
    <p class="d-note">Your recovery key. It opens the database if you forget the password. Print it or save it somewhere safe. It is shown only once.</p>
    <p class="db-path recovery-key">{recovery}</p>
    <div class="db-actions">
      <button type="button" class="chip" onclick={copyKey}>{copied ? "Copied" : "Copy"}</button>
    </div>
    <label class="lock-check"><input type="checkbox" bind:checked={saved} /> I saved the recovery key</label>
    <div class="db-actions">
      <button type="button" class="chip on" disabled={!saved || busy} onclick={finish}>Done</button>
    </div>
  {:else if info}
    {#if info.protection === "off"}
      <p class="d-note">
        {first
          ? "Optional: TinkerBell can encrypt its files, with a password or linked to your Windows login. Then nobody else can read them. You can change this any time in Settings, Database."
          : "The database file is readable by anyone who gets it. Turn protection on to encrypt it."}
      </p>
      {#if form === "enable-password"}
        <div class="lock-form">
          <input class="lock-input" type="password" autocomplete="new-password" placeholder="Password" bind:value={pw} aria-label="Password" />
          <input class="lock-input" type="password" autocomplete="new-password" placeholder="Repeat password" bind:value={pw2} aria-label="Repeat password" />
          {#if pw || pw2}<p class="d-note">{mismatch}</p>{/if}
        </div>
        <div class="db-actions">
          <button type="button" class="chip on" disabled={busy || !!mismatch} onclick={() => enable("password")}>Protect</button>
          <button type="button" class="chip" disabled={busy} onclick={reset}>Cancel</button>
        </div>
      {:else if first}
        <div class="lock-first">
          {#if info.windows_ok}
            <button type="button" class="w-big" disabled={busy} onclick={() => enable("windows")}>Link to my Windows login</button>
          {/if}
          <button type="button" class="w-big" disabled={busy} onclick={() => (form = "enable-password")}>Use a password…</button>
          <button type="button" class="w-big w-go" disabled={busy} onclick={() => onfinished?.()}>Not now</button>
        </div>
      {:else}
        <div class="db-actions">
          {#if info.windows_ok}
            <button type="button" class="chip" disabled={busy} onclick={() => enable("windows")}>Protect with Windows login</button>
          {/if}
          <button type="button" class="chip" disabled={busy} onclick={() => (form = "enable-password")}>Protect with a password…</button>
        </div>
      {/if}
    {:else}
      <p class="d-note">
        The database is encrypted.
        {info.protection === "windows" ? "It opens by itself when you are signed in to Windows." : "TinkerBell asks for the password at start."}
      </p>
      {#if form === "new-password"}
        <div class="lock-form">
          <input class="lock-input" type="password" autocomplete="new-password" placeholder="New password" bind:value={pw} aria-label="New password" />
          <input class="lock-input" type="password" autocomplete="new-password" placeholder="Repeat password" bind:value={pw2} aria-label="Repeat password" />
          {#if pw || pw2}<p class="d-note">{mismatch}</p>{/if}
        </div>
        <div class="db-actions">
          <button type="button" class="chip on" disabled={busy || !!mismatch} onclick={() => run(async () => (await api.changeProtection("password", pw), "Password set."))}>Save</button>
          <button type="button" class="chip" disabled={busy} onclick={reset}>Cancel</button>
        </div>
      {:else if form === "turn-off"}
        <p class="d-note">The database file becomes readable again.</p>
        <div class="db-actions">
          <button type="button" class="chip danger" disabled={busy} onclick={() => run(async () => (await api.unprotectDatabase(), "Protection is off."))}>Turn off</button>
          <button type="button" class="chip" disabled={busy} onclick={reset}>Cancel</button>
        </div>
      {:else}
        <div class="db-actions">
          <button type="button" class="chip" disabled={busy} onclick={() => (form = "new-password")}>{info.protection === "password" ? "Change password…" : "Use a password instead…"}</button>
          {#if info.protection === "password" && info.windows_ok}
            <button type="button" class="chip" disabled={busy} onclick={() => run(async () => (await api.changeProtection("windows", null), "Windows login is used now."))}>Use Windows login instead</button>
          {/if}
          <button type="button" class="chip" disabled={busy} onclick={() => (form = "turn-off")}>Turn off…</button>
        </div>
      {/if}
    {/if}
  {/if}
  {#if message}<p class="db-msg" class:db-fail={failed} role="status">{message}</p>{/if}
</div>
