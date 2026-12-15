<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { api, type WifiStatus } from './lib/api';
  import { errorText } from './lib/errors';
  import qrcode from '../../phone/qr.js';
  import { statusLine } from '../../phone/sync.js';
  let status = $state<WifiStatus>({ enabled: false, addresses: [], paired: [] });
  let busy = $state(false), message = $state(''), svg = $state('');
  let timer: ReturnType<typeof setInterval> | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  async function job(fn: () => Promise<void>) {busy = true; message = ''; try {await fn();} catch(e) {message = errorText(e);} finally {busy = false;}}
  async function refresh() {status = await api.wifiStatus(); if (!status.enabled) svg = '';}
  onMount(() => {void job(refresh); timer = setInterval(() => {if (!busy) void refresh().catch(() => {});}, 5000);});
  onDestroy(() => {clearInterval(timer); clearTimeout(expiry); if (svg) void api.wifiPairCancel().catch(() => {});});
  async function pair() {
    const code = await api.wifiPair();
    const q = qrcode(0, 'M'); q.addData(code, 'Byte'); q.make();
    svg = q.createSvgTag({cellSize: 4, margin: 4, scalable: true}).replaceAll('fill="white"', 'fill="var(--ivory)"');
    clearTimeout(expiry); expiry = setTimeout(() => {svg = ''; message = 'Pairing code expired. Show a new one.';}, 300000);
  }
  async function closePair() {await api.wifiPairCancel(); svg = ''; clearTimeout(expiry);}
</script>
<div data-help="wifi-sync">
  <h2 class="brief-h">Wi-Fi sync</h2>
  <p class="d-note">Optional, off by default. Linked tasks, including private tasks, and attachments travel directly on your local network, encrypted. No internet or server. QR sync stays available.</p>
  <div class="db-actions">
    <button class="chip" type="button" disabled={busy} onclick={() => job(async () => {status = await api.wifiEnable(!status.enabled); svg = '';})}>{status.enabled ? 'Turn off and forget pairings' : 'Turn on Wi-Fi sync'}</button>
    {#if status.enabled}
      <button class="chip" type="button" disabled={busy} onclick={() => job(pair)}>Show pairing QR</button>
      <button class="chip" type="button" disabled={busy || !status.paired.length} onclick={() => job(async () => {await api.wifiSync(); message = 'Sync requested. Keep Pocket open on the same Wi-Fi.';})}>Sync now</button>
    {/if}
  </div>
  {#if status.enabled}
    <p class="d-note">Paired: {status.paired.map(p => p.name).join(', ') || 'none'}. {status.addresses.length ? 'Keep Pocket open for sync. Windows may ask to allow access on private networks.' : 'No local Wi-Fi address found. Use QR.'}</p>
    <p class="d-note">Turning off forgets pairing keys here. Other devices learn when they next connect. Client isolation on guest or company Wi-Fi can block sync: use QR.</p>
    {#each status.paired as peer (peer.id)}
      <p class="d-note">{statusLine(peer.name, peer.last_sent, peer.last_received, Math.floor(Date.now() / 1000))}</p>
    {/each}
  {/if}
  {#if svg}
    <p class="d-note">In Pocket Settings, turn on Wi-Fi sync and tap Scan pairing QR. This secret code expires in five minutes; keep it private.</p>
    <div class="wifi-pair-qr" aria-label="Wi-Fi pairing QR">{@html svg}</div>
    <button class="chip" type="button" disabled={busy} onclick={() => job(closePair)}>Close pairing code</button>
  {/if}
  {#if message}<p class="d-note" role="status">{message}</p>{/if}
</div>
