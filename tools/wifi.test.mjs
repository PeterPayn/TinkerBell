import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sealFrame, openFrame, parsePair, localAddress, client, hex, CHUNK } from '../phone/wifi.js';
import * as sync from '../phone/sync.js';
import { makeTask } from '../phone/tasks.js';
import { sha256 } from '../phone/wifi-crypto.js';

const secret = 'ab'.repeat(32), from = 'phone-test', to = 'pc-test';
const peer = () => ({ device: to, name: 'PC', secret, addresses: ['http://192.168.1.2:4567'], sent: 0, received: 0 });
const document = () => ({ tasks: [makeTask({ id: 1, text: 'Read a book' }, 'phone')] });

test('shared Rust/JS HKDF and XChaCha fixture opens identically', () => {
  const v = JSON.parse(readFileSync(new URL('./wifi-cases.json', import.meta.url)));
  assert.deepEqual(sealFrame(v.secret, v.frame.from, v.frame.to, v.frame.counter, v.body, new Uint8Array(24)), v.frame);
  assert.deepEqual(openFrame(v.secret, v.frame, v.frame.from, v.frame.to, 0), v.body);
});
test('authenticated routing, counters, tampering and wrong keys are rejected', () => {
  const f = sealFrame(secret, from, to, 1, { op: 'ping' });
  assert.deepEqual(openFrame(secret, f, from, to, 0), { op: 'ping' });
  for (const [s, x, a, b, seen] of [[secret, f, from, to, 1], ['cd'.repeat(32), f, from, to, 0], [secret, {...f, counter: 2}, from, to, 0], [secret, {...f, data: '00' + f.data.slice(2)}, from, to, 0], [secret, f, to, from, 0]]) {
    assert.throws(() => openFrame(s, x, a, b, seen));
  }
  assert.throws(() => sealFrame(secret, from, to, Number.MAX_SAFE_INTEGER + 1, {}));
});
test('pairing accepts only local addresses, no credentials, redirects or public endpoints', () => {
  const p = { tinkerbell_pair: 1, device: to, name: 'PC', secret, addresses: peer().addresses };
  assert.equal(parsePair(JSON.stringify(p)).device, to);
  for (const bad of ['https://192.168.1.2:4567', 'http://example.org:4567', 'http://8.8.8.8:4567', 'http://127.0.0.1:4567', 'http://user@192.168.1.2:4567', 'http://192.168.1.2:4567/redirect', 'http://192.168.1.2:4567/?next=x']) {
    assert.equal(localAddress(bad), false, bad);
    assert.throws(() => parsePair(JSON.stringify({...p, addresses: [bad]})));
  }
  assert(localAddress('http://tinkerbell-a1b2.local:1234'));
});
function fakeHost() {
  const doc = { tasks: [] }; sync.engine(doc).device = to;
  let received = 0, sent = 0, drop = false;
  const request = async (_url, f) => {
    const body = openFrame(secret, f, from, to, received); received = f.counter;
    let answer;
    if (body.op === 'sync') {
      sync.receiveMessage(doc, body.message, 1000);
      answer = { message: sync.makeMessage(doc, from, 1000), attachments: [], need: [] };
    } else answer = { paired: true };
    const frame = sealFrame(secret, to, from, ++sent, answer);
    if (drop) {drop = false; throw Error('lost response');}
    return { status: 200, data: frame };
  };
  return { request, doc, dropNext: () => {drop = true;} };
}
test('lost response, restart, duplicate apply and offline retry preserve tasks', async () => {
  const doc = document(), host = fakeHost(), p = peer(); sync.engine(doc).device = from;
  let saved; const save = async () => {saved = structuredClone(p);};
  const session = client(doc, p, {request: host.request, save});
  await session.call({op: 'pair'});
  host.dropNext(); await assert.rejects(session.round(), /lost response/);
  assert.equal(host.doc.tasks.length, 1);
  await client(doc, saved, {request: host.request, save: async () => {}}).round();
  assert.equal(host.doc.tasks.length, 1);
  assert.equal(doc.tasks[0].text, 'Read a book');
});
test('failed counter persistence sends no network request', async () => {
  let requests = 0; const doc = document(); sync.engine(doc).device = from;
  await assert.rejects(client(doc, peer(), { request: async () => {requests++;}, save: async () => {throw Error('storage full');} }).call({op:'ping'}), /storage full/);
  assert.equal(requests, 0);
});
test('attachments download in bounded chunks and publish only after hash verification', async () => {
  const doc = document(), p = peer(); sync.engine(doc).device = from;
  sync.linkTask(doc, to, doc.tasks[0]);
  const bytes = new Uint8Array(CHUNK + 23).fill(42), file = {uid:'file-one', entry:doc.tasks[0].uid, name:'pages.pdf', media_type:'application/pdf', size:bytes.length, sha256:hex(sha256(bytes)), origin_device:to, added_at:100, deleted_at:null};
  let sent = 0, corrupt = false; const stored = new Map(); let published = false;
  const request = async (_url,f) => {
    const body = openFrame(secret,f,from,to,0);
    let r;
    if (body.op === 'sync') r = {message:{...body.message,device:to,summary:{},entries:[]},attachments:[file],need:[]};
    else {let part=bytes.subarray(body.offset,body.offset+CHUNK);if(corrupt)part=new Uint8Array(part).fill(0);r={bytes:hex(part)};}
    return {status:200,data:sealFrame(secret,to,from,++sent,r)};
  };
  const files = {write:async (path,part,append) => {assert(part.length<=CHUNK);stored.set(path,append ? new Uint8Array([...stored.get(path),...part]) : part);}, publish:async()=>{published=true;},remove:async()=>{}};
  await client(doc,p,{request,save:async()=>{},files}).round();
  assert(published); assert.equal(doc.tasks[0].attachments[0].sha256,file.sha256);
  doc.tasks[0].attachments=[]; corrupt=true; published=false;
  await assert.rejects(client(doc,p,{request,save:async()=>{},files}).round(),/hash/);
  assert(!published); assert.equal(doc.tasks[0].attachments.length,0);
});
