import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import ts from '../ui/node_modules/typescript/lib/typescript.js';

const source = ts.transpileModule(readFileSync(new URL('../ui/src/lib/theme.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function windowFixture({ saved = null, shell = 'dark', light = false, unavailable = false } = {}) {
  const events = {}, mediaEvents = {}, values = new Map(saved ? [['tinkerbell-theme', saved]] : []);
  const media = { matches: light, addEventListener: (name, fn) => { mediaEvents[name] = fn; } };
  const document = { documentElement: { dataset: {} } };
  const context = {
    exports: {}, document,
    require: () => ({ api: { status: async () => { if (unavailable) throw Error('offline'); return { theme: shell }; } } }),
    localStorage: { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) },
    window: { matchMedia: () => media, addEventListener: (name, fn) => { events[name] = fn; } },
  };
  vm.runInNewContext(source, context);
  return { api: context.exports, document, media, events, mediaEvents, values, theme: () => document.documentElement.dataset.theme };
}

test('saved light applies before the shell answers; shell choice is authoritative', async () => {
  const w = windowFixture({ saved: 'light', shell: 'dark' });
  const ready = w.api.initTheme();
  assert.equal(w.theme(), 'light');
  await ready;
  assert.equal(w.theme(), 'dark');
});

test('the shell restores all supported choices', async () => {
  for (const [shell, light, want] of [['dark', true, 'dark'], ['light', false, 'light'], ['system', true, 'light'], ['system', false, 'dark']]) {
    const w = windowFixture({ shell, light }); await w.api.initTheme();
    assert.equal(w.theme(), want); assert.equal(w.values.get('tinkerbell-theme'), shell);
  }
});

test('System follows OS changes while explicit Light stays fixed', async () => {
  const w = windowFixture({ shell: 'system' }); await w.api.initTheme();
  w.media.matches = true; w.mediaEvents.change(); assert.equal(w.theme(), 'light');
  w.api.setThemeChoice('light'); w.media.matches = false; w.mediaEvents.change();
  assert.equal(w.theme(), 'light');
});

test('a choice in the other window updates this window and ignores invalid storage', async () => {
  const w = windowFixture({ light: true }); await w.api.initTheme();
  w.events.storage({ key: 'tinkerbell-theme', newValue: 'light' }); assert.equal(w.theme(), 'light');
  w.events.storage({ key: 'tinkerbell-theme', newValue: 'system' }); assert.equal(w.theme(), 'light');
  w.media.matches = false; w.mediaEvents.change(); assert.equal(w.theme(), 'dark');
  w.events.storage({ key: 'tinkerbell-theme', newValue: 'invalid' }); assert.equal(w.theme(), 'dark');
});

test('saved choice survives an unavailable shell and unavailable storage', async () => {
  const w = windowFixture({ saved: 'light', unavailable: true }); await w.api.initTheme(); assert.equal(w.theme(), 'light');
  const empty = windowFixture({ unavailable: true }); await empty.api.initTheme(); assert.equal(empty.theme(), 'dark');
});
