// Optional Wi-Fi sync.
import * as sync from "../sync.js";
import * as wifi from "../wifi.js";
import { $, els } from "./dom.js";
import { ask, toast } from "./feedback.js";
import { pushWidgets } from "./home-widgets.js";
import { render } from "./list.js";
import { queueReminders } from "./notifications.js";
import { Files, native } from "./platform.js";
import { openScan } from "./receive.js";
import { decideConflicts, me, notePc, syncDocument } from "./send.js";
import { nativeSave, persist, restored, state } from "./store.js";

// SY1: optional local sync. Native HTTP keeps cleartext local transport out of the WebView;
// every body is authenticated encryption. QR is still available when a network isolates clients.
const WifiHttp = native("CapacitorHttp"), WifiDiscovery = native("WifiDiscovery");
var wifiBusy = false; let wifiLastPoll = 0;
function wifiPeers() {return Object.values(state.syncEngine?.wifi?.peers ?? {});}
function wifiOn() {return !!state.syncEngine?.wifi?.enabled;}
export function renderWifi() {
  const on = wifiOn();
  $("st-wifi-on").checked = on;
  $("st-wifi-pair").disabled = !on || wifiBusy;
  $("st-wifi-sync").disabled = !on || wifiBusy || !wifiPeers().length;
  $("st-wifi-status").textContent = !on ? "Off. QR sync is always available." : !native("CapacitorHttp") ? "Wi-Fi sync needs the Android or iPhone app." : !wifiPeers().length ? "On. Show the pairing QR in PC Settings, Wi-Fi sync, then scan it here." : wifiPeers().map(p => `${p.name}: ${p.last ? "last synced " + new Date(p.last * 1000).toLocaleString() : "paired"}`).join(" · ");
}
async function wifiSave() {
  if (!persist({ quiet: true })) throw Error("Could not save Wi-Fi state. Check phone storage.");
  await nativeSave;
}
const wifiFiles = Files ? {
  read: async (path, offset, length) => {if (!WifiDiscovery) throw Error("Update Pocket to sync attachments."); const r = await WifiDiscovery.readChunk({ path, offset, length }); const binary = atob(r.data); return Uint8Array.from(binary, c => c.charCodeAt(0));},
  write: async (path, bytes, append) => {let binary = ""; for (const b of bytes) binary += String.fromCharCode(b); await Files[append ? "appendFile" : "writeFile"]({ path, data: btoa(binary), directory: "DATA", recursive: true });},
  publish: async (from, to) => {try {await Files.stat({ path: to, directory: "DATA" }); await Files.deleteFile({ path: from, directory: "DATA" });} catch {await Files.rename({ from, to, directory: "DATA", toDirectory: "DATA" });}},
  remove: (path) => Files.deleteFile({ path, directory: "DATA" }),
} : null;
function wifiSession(peer) {
  return wifi.client(syncDocument(), peer, { save: wifiSave, files: wifiFiles,
    request: (url, frame) => {
      if (!WifiHttp) throw Error("Wi-Fi sync needs the app. Use QR.");
      return WifiHttp.request({ url, method: "POST", headers: { "Content-Type": "application/json" }, data: frame, responseType: "json", connectTimeout: 4000, readTimeout: 20000, disableRedirects: true });
    },
  });
}
async function wifiLocate(peer) {
  if (!WifiDiscovery) return;
  const r = await WifiDiscovery.discover({ device: peer.device }).catch(() => null);
  if (r?.addresses?.length) {peer.addresses = [...new Set([...r.addresses.filter(wifi.localAddress), ...peer.addresses])]; peer.address = null;}
}
export async function pairWifi(text) {
  if (!wifiOn()) { toast("Turn on Wi-Fi sync in Settings first."); return; }
  let peer;
  try { peer = wifi.parsePair(text); } catch (e) {toast(e.message); return;}
  if (peer.device === me().id || wifiBusy) return;
  if (!(await ask(`Pair with ${peer.name}? Linked tasks, including private ones, and their files travel directly on your Wi-Fi. No internet or server.`, "Pair", "Cancel", "Wi-Fi pairing"))) return;
  wifiBusy = true; renderWifi();
  const e = sync.engine(syncDocument()); e.wifi ??= { enabled: true, peers: {} };
  // Keep the new key and counters even when a response is lost. A retry or a fresh pairing QR recovers it.
  e.wifi.peers[peer.device] = peer;
  try {
    await wifiSave(); await wifiLocate(peer);
    await wifiSession(peer).call({ op: "pair", name: e.name });
    notePc({ id: peer.device, name: peer.name });
    await wifiSession(peer).round();
    queueReminders(); pushWidgets();
    render(); toast("Paired and synced with " + peer.name);
    await decideConflicts({ id: peer.device, name: peer.name });
  } catch (error) {toast("Wi-Fi: " + error.message + " Use QR if not reachable.");}
  finally {wifiBusy = false; renderWifi();}
}
async function wifiSync(manual = false, poll = false) {
  if (!wifiOn() || !WifiHttp || wifiBusy || document.hidden || !restored) return;
  wifiBusy = true; renderWifi();
  try {
    for (const peer of wifiPeers()) {
      try {
        if (!poll) await wifiLocate(peer);
        const session = wifiSession(peer);
        if (poll) { const r = await session.call({ op: "ping" }); if (r.request === peer.request) continue; peer.request = r.request; }
        const r = await session.round();
        await wifiSave(); queueReminders(); pushWidgets(); render();
        if (manual) toast(`Synced with ${peer.name}${r.conflicts ? "; some tasks changed on both sides" : ""}.`);
        if (r.conflicts) await decideConflicts({ id: peer.device, name: peer.name });
      } catch (error) {
        if (error.revoked) {delete state.syncEngine.wifi.peers[peer.device]; await wifiSave();}
        if (manual || error.revoked) toast("Wi-Fi: " + error.message + " Use QR if not reachable.");
      }
    }
  } finally {wifiBusy = false; renderWifi();}
}

export function initWifiSync() {
  $("st-wifi-on").addEventListener("change", async (event) => {
    const on = event.target.checked;
    const e = sync.engine(syncDocument());
    if (!on) {
      if (wifiBusy) {event.target.checked = true; toast("Wait for this sync to finish, then turn it off."); return;}
      wifiBusy = true;
      for (const peer of wifiPeers()) await wifiSession(peer).call({ op: "forget" }).catch(() => {});
      wifiBusy = false;
      e.wifi = { enabled: false, peers: {} };
    } else e.wifi = { enabled: true, peers: e.wifi?.peers ?? {} };
    await wifiSave().catch(e => toast(e.message)); renderWifi();
  });
  $("st-wifi-pair").addEventListener("click", async () => {
    if (!wifiOn()) return;
    await openScan();
    if (!els.scan.hidden) els.scanInfo.textContent = "In PC Settings: Wi-Fi sync, Show pairing QR. Hold steady.";
  });
  $("st-wifi-sync").addEventListener("click", () => wifiSync(true));
  // Only visible apps poll for a PC's Sync request. No background service and no internet requests.
  setTimeout(() => wifiSync(), 1000);
  document.addEventListener("visibilitychange", () => {if (!document.hidden) wifiSync();});
  setInterval(() => {if (Date.now() - wifiLastPoll > 5000) {wifiLastPoll = Date.now(); wifiSync(false, true);}}, 5000);
}
