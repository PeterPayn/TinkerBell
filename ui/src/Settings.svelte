<script lang="ts">
  import { errorText } from "./lib/errors";
  import { onMount } from "svelte";
  import { api, type SettingValues, type SettingsView, type ShellStatus } from "./lib/api";
  import { setThemeChoice, setRowSides } from "./lib/theme";
  import Database from "./Database.svelte";
  import WifiSync from "./WifiSync.svelte";
  import SyncFile from "./SyncFile.svelte";

  let { onimported }: { onimported: (message: string) => void } = $props();

  let view = $state<SettingsView | null>(null);
  let status = $state<ShellStatus | null>(null);
  let backup = $state<string | null>(null);
  let message = $state("");
  let failed = $state(false);
  let listening = $state(false);

  const isMac = /Mac/.test(navigator.platform);
  const isWindows = /Win/.test(navigator.platform);
  const v = $derived(view?.values);
  const d = $derived(view?.defaults);

  // Same limits as the core (`prefs::number_range`).
  const RANGES: Record<string, [number, number]> = {
    review_open_days: [1, 365],
    review_waiting_days: [1, 365],
    closed_hide_days: [1, 3650],
    brief_snooze_minutes: [1, 1440],
  };

  const STATE_NAMES: Record<string, string> = {
    BW: "Baden-Württemberg", BY: "Bayern", BE: "Berlin", BB: "Brandenburg",
    HB: "Bremen", HH: "Hamburg", HE: "Hessen", MV: "Mecklenburg-Vorpommern",
    NI: "Niedersachsen", NW: "Nordrhein-Westfalen", RP: "Rheinland-Pfalz", SL: "Saarland",
    SN: "Sachsen", ST: "Sachsen-Anhalt", SH: "Schleswig-Holstein", TH: "Thüringen",
  };

  const numbers: { key: keyof SettingValues; label: string; hint: string; unit: string }[] = [
    { key: "review_open_days", label: "Open entries come back after", hint: "Untouched open entries show up in Review.", unit: "days" },
    { key: "review_waiting_days", label: "Handed-off entries come back after", hint: "When you are waiting for someone.", unit: "days" },
    { key: "closed_hide_days", label: "Hide finished entries after", hint: "They stay in the Done list.", unit: "days" },
    { key: "brief_snooze_minutes", label: "Snooze the morning brief by", hint: "When you tap Later.", unit: "min" },
  ];

  onMount(async () => {
    try {
      [view, status, backup] = await Promise.all([api.settingsView(), api.status(), api.lastBackup()]);
    } catch (e) {
      note(errorText(e), true);
    }
  });

  function note(text: string, bad = false) {
    message = text;
    failed = bad;
  }

  async function reload() {
    try {
      view = await api.settingsView();
    } catch {
      // Keep what is shown.
    }
  }

  function show<K extends keyof SettingValues>(key: K, value: SettingValues[K]) {
    if (view) view = { ...view, values: { ...view.values, [key]: value } };
  }

  async function run(work: () => Promise<void>) {
    try {
      await work();
      note("Saved.");
    } catch (e) {
      note(errorText(e), true);
      await reload();
    }
  }

  const setTheme = (t: SettingValues["theme"]) =>
    run(async () => {
      await api.setTheme(t);
      setThemeChoice(t);
      show("theme", t);
    });

  const setFlag = (key: "autostart" | "hide_spark" | "hide_main", on: boolean) =>
    run(async () => {
      if (key === "autostart") await api.setAutostart(on);
      else await api.setHideFromCapture(key === "hide_spark" ? "spark" : "main", on);
      show(key, on);
    });

  const setHotkey = (keys: string) =>
    run(async () => {
      await api.setHotkey(keys);
      show("hotkey", keys);
    });

  async function setNumber(key: keyof SettingValues, input: HTMLInputElement) {
    const [lo, hi] = RANGES[key];
    const n = Number(input.value);
    if (!Number.isInteger(n) || n < lo || n > hi) {
      note(`Please use a whole number from ${lo} to ${hi}.`, true);
      // The shown value did not change in state, so put the old one back by hand.
      input.value = String(v?.[key] ?? "");
      return;
    }
    await run(async () => void (view = await api.setSetting(key, String(n))));
  }

  const setPlain = (key: keyof SettingValues, value: string) =>
    run(async () => {
      view = await api.setSetting(key, value);
      if (key === "swap_row_buttons") setRowSides(value === "1");
    });

  /** Back to the default, through the same path as a normal change. */
  function reset(key: keyof SettingValues) {
    if (!d) return;
    const value = d[key];
    if (key === "theme") return setTheme(value as SettingValues["theme"]);
    if (key === "hotkey") return setHotkey(value as string);
    if (key === "autostart" || key === "hide_spark" || key === "hide_main") return setFlag(key, value as boolean);
    if (key === "phone_private" || key === "swap_row_buttons" || key === "x_quits_all") return setPlain(key, value ? "1" : "0");
    return setPlain(key, String(value));
  }

  const changed = (key: keyof SettingValues) => !!v && !!d && v[key] !== d[key];
  const pretty = (keys: string) => keys.replace("Super", isMac ? "Cmd" : "Win");
  /** The default as the reset link shows it: on/off for switches, the Windows name for the hotkey. */
  function defaultText(key: keyof SettingValues): string {
    const x = d?.[key];
    if (typeof x === "boolean") return x ? "on" : "off";
    return key === "hotkey" ? pretty(String(x)) : String(x);
  }

  // Hotkey capture: one press of modifier(s) plus a key, in the format the shell wants.
  function keyName(code: string): string | null {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
    const named: Record<string, string> = { Space: "Space", Enter: "Enter", Tab: "Tab", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right" };
    return named[code] ?? null;
  }

  function onKey(e: KeyboardEvent) {
    if (!listening) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") {
      listening = false;
      return;
    }
    if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
    const key = keyName(e.code);
    const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean);
    if (!key) return note("That key cannot be used. Try a letter, a number or an F-key.", true);
    if (mods.length === 0) return note("Hold a modifier (Ctrl, Alt, Shift, Cmd or Win) together with the key.", true);
    listening = false;
    void setHotkey([...mods, key].join("+"));
  }
</script>

<svelte:window onkeydowncapture={onKey} />

{#snippet resetLink(key: keyof SettingValues)}
  {#if changed(key)}
    <button type="button" class="set-reset" onclick={() => reset(key)}>Reset to {defaultText(key)}</button>
  {:else}
    <span class="set-reset-slot"></span>
  {/if}
{/snippet}

<section class="content settings" data-help="settings">
  <h1 class="brief-title">Settings</h1>
  <p class="d-note set-msg" class:db-fail={failed} role="status">{message || "Changes apply at once."}</p>

  {#if v && d && view}
    <h2 class="brief-h">Look</h2>
    <div class="set-row">
      <span class="set-label">Theme</span>
      <span class="set-field" role="group" aria-label="Theme">
        {#each ["system", "light", "dark"] as t (t)}
          <button type="button" class="chip" class:on={v.theme === t} aria-pressed={v.theme === t} onclick={() => setTheme(t as SettingValues["theme"])}>{t.charAt(0).toUpperCase() + t.slice(1)}</button>
        {/each}
      </span>
      {@render resetLink("theme")}
    </div>

    <h2 class="brief-h">Capture</h2>
    <div class="set-row">
      <span class="set-label">Hotkey<small>Opens Spark from anywhere.</small></span>
      <span class="set-field">
        <button type="button" class="chip" class:on={listening} onclick={() => ((listening = !listening), note(""))}>
          {listening ? "Press the new keys… (Esc cancels)" : pretty(v.hotkey)}
        </button>
      </span>
      {@render resetLink("hotkey")}
    </div>
    <div class="set-row">
      <label class="set-label" for="set-autostart">Start with Windows<small>{!isWindows ? "Available on Windows only." : ""}</small></label>
      <span class="set-field" data-help="autostart"><input id="set-autostart" type="checkbox" checked={v.autostart} disabled={!isWindows} onchange={(e) => setFlag("autostart", e.currentTarget.checked)} aria-label="Start with Windows" /></span>
      {@render resetLink("autostart")}
    </div>
    <div class="set-row">
      <label class="set-label" for="set-x_quits_all">X quits TinkerBell<small>Off: X closes only its own window. The app ends when both are closed.</small></label>
      <span class="set-field"><input id="set-x_quits_all" type="checkbox" checked={v.x_quits_all} onchange={(e) => setPlain("x_quits_all", e.currentTarget.checked ? "1" : "0")} aria-label="X quits TinkerBell" /></span>
      {@render resetLink("x_quits_all")}
    </div>

    <h2 class="brief-h">Reminders</h2>
    {#each numbers as n (n.key)}
      <div class="set-row">
        <span class="set-label">{n.label}<small>{n.hint}</small></span>
        <span class="set-field">
          <input type="number" value={v[n.key]} min={RANGES[n.key][0]} max={RANGES[n.key][1]} onchange={(e) => setNumber(n.key, e.currentTarget)} aria-label={n.label} />
          {n.unit}
        </span>
        {@render resetLink(n.key)}
      </div>
    {/each}
    <div class="set-row">
      <span class="set-label">Morning brief starts at<small>Earliest time it offers itself.</small></span>
      <span class="set-field">
        <select value={String(v.brief_hour)} onchange={(e) => setPlain("brief_hour", e.currentTarget.value)} aria-label="Morning brief hour">
          {#each Array.from({ length: 24 }, (_, h) => h) as h (h)}<option value={String(h)}>{h}:00</option>{/each}
        </select>
      </span>
      {@render resetLink("brief_hour")}
    </div>

    <h2 class="brief-h">Privacy</h2>
    <div class="set-row">
      <label class="set-label" for="set-hide_spark">Hide Spark from screen capture<small>{status && !status.capture_supported ? "Needs Windows 10 2004 or newer." : "Screenshots and screen sharing show black."}</small></label>
      <span class="set-field"><input id="set-hide_spark" type="checkbox" checked={v.hide_spark} disabled={status ? !status.capture_supported : false} onchange={(e) => setFlag("hide_spark", e.currentTarget.checked)} aria-label="Hide Spark from screen capture" /></span>
      {@render resetLink("hide_spark")}
    </div>
    <div class="set-row">
      <label class="set-label" for="set-hide_main">Hide TinkerBell from screen capture</label>
      <span class="set-field"><input id="set-hide_main" type="checkbox" checked={v.hide_main} disabled={status ? !status.capture_supported : false} onchange={(e) => setFlag("hide_main", e.currentTarget.checked)} aria-label="Hide TinkerBell from screen capture" /></span>
      {@render resetLink("hide_main")}
    </div>

    <div class="set-row">
      <label class="set-label" for="set-phone_private">Send private entries to the phone<small>Private entries tagged ToPhone. Off: they stay on the PC.</small></label>
      <span class="set-field"><input id="set-phone_private" type="checkbox" checked={v.phone_private} onchange={(e) => setPlain("phone_private", e.currentTarget.checked ? "1" : "0")} aria-label="Send private entries to the phone" /></span>
      {@render resetLink("phone_private")}
    </div>

    <div class="set-row">
      <label class="set-label" for="set-swap_row_buttons">Done on the right<small>Swaps the row buttons: Done (or Reinstate) on the right, Delete on the left.</small></label>
      <span class="set-field"><input id="set-swap_row_buttons" type="checkbox" checked={v.swap_row_buttons} onchange={(e) => setPlain("swap_row_buttons", e.currentTarget.checked ? "1" : "0")} aria-label="Done on the right" /></span>
      {@render resetLink("swap_row_buttons")}
    </div>

    <h2 class="brief-h">Calendar and data</h2>
    <div class="set-row">
      <span class="set-label">Holidays of<small>Used when you pick a due date.</small></span>
      <span class="set-field">
        <select value={v.holiday_state} onchange={(e) => setPlain("holiday_state", e.currentTarget.value)} aria-label="Holiday state">
          {#each view.states as code (code)}<option value={code}>{STATE_NAMES[code] ?? code}</option>{/each}
        </select>
      </span>
      {@render resetLink("holiday_state")}
    </div>
    <Database {onimported} {backup} />
    <WifiSync />
    <SyncFile />
  {:else if !message}
    <p class="d-note">Loading…</p>
  {/if}
</section>
