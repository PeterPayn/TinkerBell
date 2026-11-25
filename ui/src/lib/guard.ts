// Imported first by Spark's page, so it runs before any other module of the page. If another
// module throws while loading, this still shows the error and writes it to data\tinkerbell.log.
type Core = { invoke: (cmd: string, args?: unknown) => Promise<unknown> };

export function report(message: string) {
  try {
    const core = (window as unknown as { __TAURI__?: { core?: Core } }).__TAURI__?.core;
    void core?.invoke("log_page_error", { window: "spark", message })?.catch(() => {});
  } catch {
    // Nothing more to try.
  }
}

export function showError(what: unknown) {
  const text = what instanceof Error ? `${what.message}\n${what.stack ?? ""}` : String(what);
  report(`error: ${text}`);
  const box = document.getElementById("app") ?? document.body;
  box.style.cssText = "display:block;padding:6px;color:#fff;background:#400;font:11px/1.3 monospace;white-space:pre-wrap;overflow:auto;height:100vh;user-select:text";
  box.textContent = `Spark failed to start:\n${text}`;
}

window.addEventListener("error", (e) => showError(e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => showError(e.reason));
report("guard loaded");
