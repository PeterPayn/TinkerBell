// SY1. Pure framing and a client with injected network/storage adapters; no page or native APIs here.
import { xchacha20poly1305, hkdf, sha256 } from './wifi-crypto.js';
import * as sync from './sync.js';
export const CHUNK = 192 * 1024;
const enc = new TextEncoder(), dec = new TextDecoder();
export const hex = (b) => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
export function unhex(s) { if (typeof s !== 'string' || !/^([a-f0-9]{2})*$/i.test(s)) throw Error('Invalid Wi-Fi bytes.'); return Uint8Array.from(s.match(/../g) ?? [], h => parseInt(h, 16)); }
const idOK = (id) => typeof id === 'string' && /^[a-z0-9-]{1,80}$/i.test(id);
export function localAddress(address) {
  try {
    const u = new URL(address);
    if (u.protocol !== 'http:' || u.username || u.password || u.search || u.hash || !['', '/'].includes(u.pathname) || !u.port) return false;
    if (/^tinkerbell-[a-z0-9-]+\.local$/i.test(u.hostname)) return true;
    const n = u.hostname.split('.').map(Number);
    return n.length === 4 && n.every(x => Number.isInteger(x) && x >= 0 && x <= 255) && (n[0] === 10 || (n[0] === 172 && n[1] >= 16 && n[1] <= 31) || (n[0] === 192 && n[1] === 168));
  } catch { return false; }
}
export function parsePair(text) {
  let p; try { p = JSON.parse(text); } catch { throw Error('This is not a Wi-Fi pairing QR.'); }
  if (p?.tinkerbell_pair !== 1 || !idOK(p.device) || !/^[a-f0-9]{64}$/i.test(p.secret) || !Array.isArray(p.addresses) || !p.addresses.length || p.addresses.length > 32 || !p.addresses.every(localAddress)) throw Error('This is not a local Wi-Fi pairing QR.');
  return { device: p.device, name: String(p.name || 'PC').slice(0, 100), secret: p.secret, addresses: [...p.addresses], sent: 0, received: 0 };
}
const aad = (f) => enc.encode(`tb-wifi-v1|${f.from}|${f.to}|${f.counter}`);
const key = (secret, from, to) => hkdf(sha256, unhex(secret), enc.encode('tinkerbell-wifi-v1'), enc.encode(`${from}|${to}`), 32);
export function sealFrame(secret, from, to, counter, body, nonce = crypto.getRandomValues(new Uint8Array(24))) {
  if (!idOK(from) || !idOK(to) || !Number.isSafeInteger(counter) || counter <= 0 || unhex(secret).length !== 32) throw Error('Pair again: invalid sync counter or key.');
  const f = { v: 1, from, to, counter, nonce: hex(nonce), data: '' };
  f.data = hex(xchacha20poly1305(key(secret, from, to), nonce, aad(f)).encrypt(enc.encode(JSON.stringify(body))));
  return f;
}
export function openFrame(secret, f, from, to, seen) {
  if (f.v !== 1 || f.from !== from || f.to !== to || !Number.isSafeInteger(f.counter) || f.counter <= seen) throw Error('Wi-Fi pairing is no longer valid. Pair again.');
  return JSON.parse(dec.decode(xchacha20poly1305(key(secret, from, to), unhex(f.nonce), aad(f)).decrypt(unhex(f.data))));
}
const now = () => Math.floor(Date.now() / 1000);
const alive = t => !t.deleted_at && !t.archived_at;
export function manifest(doc, partner) {
  const links = sync.engine(doc).partners[partner]?.links ?? {};
  // Old attachment records used the hash prefix as identity: one file on two tasks then
  // collided. Upgrade these identities before they ever leave the phone.
  for (const t of doc.tasks) for (const a of t.attachments ?? []) if (a.uid?.length === 16 && !a.wifi) a.uid = crypto.randomUUID().replaceAll('-', '');
  return doc.tasks.filter(t => t.uid && links[t.uid]).flatMap(t => [...(t.attachments ?? []), ...(t.attachmentTombstones ?? [])].filter(a => a.local || a.wifi).map(a => ({ uid: a.uid, entry: t.uid, name: a.name, media_type: a.type || '', size: a.size, sha256: a.sha256, origin_device: a.origin_device || sync.engine(doc).device, added_at: a.added_at ?? a.added ?? now(), deleted_at: a.deleted_at ?? null })));
}
export function checkFile(m) {
  if (!idOK(m?.uid) || !idOK(m?.entry) || !/^[a-f0-9]{64}$/i.test(m.sha256) || !Number.isSafeInteger(m.size) || m.size < 0 || typeof m.name !== 'string' || m.name.length > 512 || typeof m.media_type !== 'string' || m.media_type.length > 256) throw Error('Invalid attachment metadata.');
}
/** A session serializes every request. Commit counters before sending and after authenticating,
 * so lost responses can be retried without nonce/counter reuse. `request` must never follow redirects. */
export function client(doc, peer, { request, save, files }) {
  let queue = Promise.resolve();
  const me = sync.engine(doc).device;
  async function send(body) {
    let last;
    for (const address of [...new Set([peer.address, ...peer.addresses].filter(Boolean))]) {
      if (!localAddress(address)) continue;
      try {
        const counter = peer.sent + 1;
        const frame = sealFrame(peer.secret, me, peer.device, counter, body);
        peer.sent = counter; await save();
        const response = await request(address + '/wifi', frame);
        if (response.status === 403) { const e = Error('Pairing was removed or expired. Pair again.'); throw e; }
        if (response.status !== 200) throw Error('Local connection failed.');
        const out = openFrame(peer.secret, response.data, peer.device, me, peer.received);
        peer.received = response.data.counter; peer.address = address;
        await save();
        if (out.error) throw Error(out.error);
        return out;
      } catch (e) { if (e.revoked) throw e; last = e; }
    }
    throw last ?? Error('Not reachable, use QR. Check that both devices use the same Wi-Fi.');
  }
  const call = (body) => {const work = queue.then(() => send(body)); queue = work.catch(() => {}); return work;};
  async function round() {
    const message = sync.makeMessage(doc, peer.device, now());
    const response = await call({ op: 'sync', message, attachments: manifest(doc, peer.device) });
    if (response.message.device !== peer.device) throw Error('Wrong sync partner.');
    const report = sync.receiveMessage(doc, response.message, now());
    await save();
    for (const m of response.need ?? []) {
      checkFile(m);
      const task = doc.tasks.find(t => t.uid === m.entry);
      const a = task?.attachments.find(a => a.uid === m.uid && a.sha256 === m.sha256 && a.local && !a.deleted_at);
      if (!a || !files) continue;
      const hash = sha256.create(); let size = 0;
      for (let offset = 0, index = 0; offset < m.size || index === 0; offset += CHUNK, index++) {
        const bytes = await files.read(a.file, offset, CHUNK);
        if (bytes.length !== Math.min(CHUNK, m.size - offset)) throw Error('Attachment changed or is damaged.');
        hash.update(bytes); size += bytes.length;
        await call({ op: 'put', file: m, index, bytes: hex(bytes) });
      }
      if (size !== m.size || hex(hash.digest()) !== m.sha256) throw Error('Attachment changed or is damaged.');
    }
    for (const m of response.attachments ?? []) {
      checkFile(m);
      const task = doc.tasks.find(t => t.uid === m.entry);
      if (!task || !sync.engine(doc).partners[peer.device]?.links[m.entry]) throw Error('Attachment belongs to an unlinked task.');
      const existing = task.attachments.find(a => a.uid === m.uid);
      if (existing && (existing.sha256 !== m.sha256 || existing.size !== m.size)) throw Error('Attachment identity does not match.');
      const seen = (peer.attachmentSeen ??= {});
      if (m.deleted_at) {
        if (seen[m.uid] !== true) {
          if (existing) task.attachments = task.attachments.filter(a => a.uid !== m.uid);
          task.attachmentTombstones ??= [];
          if (!task.attachmentTombstones.some(a => a.uid === m.uid)) task.attachmentTombstones.push(existing ? { ...existing, deleted_at: m.deleted_at, wifi: true } : { ...m, type: m.media_type, wifi: true });
        }
        seen[m.uid] = true; continue;
      }
      const tombstone = task.attachmentTombstones?.find(a => a.uid === m.uid);
      if (tombstone) {
        if (seen[m.uid] !== true) {seen[m.uid] = false; continue;}
        task.attachmentTombstones = task.attachmentTombstones.filter(a => a.uid !== m.uid);
        if (tombstone.local) {delete tombstone.deleted_at; task.attachments.push(tombstone); seen[m.uid] = false; continue;}
      }
      seen[m.uid] = false;
      if (existing?.local || !alive(task)) continue;
      if (!files) continue;
      const file = 'attachments/' + m.sha256, tmp = 'attachments/.wifi-' + m.uid;
      const hash = sha256.create(); let size = 0;
      try {
        for (let offset = 0; offset < m.size || offset === 0; offset += CHUNK) {
          const r = await call({ op: 'get', uid: m.uid, offset });
          const chunk = unhex(r.bytes);
          if (chunk.length !== Math.min(CHUNK, m.size - offset)) throw Error('Incomplete attachment.');
          hash.update(chunk); size += chunk.length;
          await files.write(tmp, chunk, offset > 0);
        }
        if (size !== m.size || hex(hash.digest()) !== m.sha256) throw Error('Attachment hash does not match.');
        await files.publish(tmp, file);
        const a = { uid: m.uid, name: m.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0,120), type: m.media_type, size: m.size, sha256: m.sha256, added: m.added_at, origin_device: m.origin_device, file, local: true, wifi: true };
        if (existing) Object.assign(existing, a); else task.attachments.push(a);
        await save();
      } finally { await files.remove(tmp).catch(() => {}); }
    }
    peer.last = now(); await save();
    return report;
  }
  return { call, round };
}
