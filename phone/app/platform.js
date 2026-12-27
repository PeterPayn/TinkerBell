// Native helpers of the app shells.

// Native helpers of the app shells (Capacitor). In a plain browser they are null and the web fallback runs.
export const cap = window.Capacitor;
// No bundler here, so no @capacitor/core registerPlugin: build the proxy from the headers the shell injects
// (iOS only injects headers; Android also exports Capacitor.Plugins.<name>).
export function native(name) {
  if (!cap?.isNativePlatform?.() || !cap.nativePromise) return null;
  const h = cap.PluginHeaders?.find((p) => p.name === name);
  if (!h) return cap.Plugins?.[name] ?? null;
  return Object.fromEntries(h.methods.map((m) => [m.name, (o = {}) => cap.nativePromise(name, m.name, o)]));
}
export const Prefs = native("Preferences"); // app storage: iOS may clear web storage when the phone is nearly full
export const Files = native("Filesystem"), ShareSheet = native("Share");
export const ShareTarget = native("ShareTarget"); // AT2b: what other apps shared to Pocket (Android only)
export const WidgetBridge = native("WidgetBridge"); // home-screen widgets; persist() feeds the native snapshot
export const LocalNotes = native("LocalNotifications"); // PF8 reminders; declared early because persist() queues them
export const Haptics = native("Haptics"); // iPhone has no navigator.vibrate
export const StatusBar = native("StatusBar");
