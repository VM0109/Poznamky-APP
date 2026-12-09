import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideRemoteUpdate, createPoller } from '../js/sync.js';

const base = {
  openNoteId: 'n1',
  localDirty: false,
  baseModifiedTime: '2026-12-09T10:00:00.000Z',
};

test('decideRemoteUpdate: jiná poznámka -> ignore', () => {
  const r = decideRemoteUpdate({
    ...base,
    change: { fileId: 'n2', modifiedTime: '2026-12-09T11:00:00.000Z', removed: false },
  });
  assert.equal(r, 'ignore');
});

test('decideRemoteUpdate: moje vlastní uložení -> ignore', () => {
  const r = decideRemoteUpdate({
    ...base,
    change: { fileId: 'n1', modifiedTime: base.baseModifiedTime, removed: false },
  });
  assert.equal(r, 'ignore');
});

test('decideRemoteUpdate: novější a nic neupravuju -> reload', () => {
  const r = decideRemoteUpdate({
    ...base,
    change: { fileId: 'n1', modifiedTime: '2026-12-09T11:00:00.000Z', removed: false },
  });
  assert.equal(r, 'reload');
});

test('decideRemoteUpdate conflict: novější a mám neuložené změny', () => {
  const r = decideRemoteUpdate({
    ...base,
    localDirty: true,
    change: { fileId: 'n1', modifiedTime: '2026-12-09T11:00:00.000Z', removed: false },
  });
  assert.equal(r, 'conflict');
});

test('decideRemoteUpdate: smazaná otevřená poznámka -> closed', () => {
  const r = decideRemoteUpdate({
    ...base,
    change: { fileId: 'n1', removed: true },
  });
  assert.equal(r, 'closed');
});

test('decideRemoteUpdate: nic otevřeného -> ignore', () => {
  const r = decideRemoteUpdate({
    ...base,
    openNoteId: null,
    change: { fileId: 'n1', modifiedTime: 'x', removed: false },
  });
  assert.equal(r, 'ignore');
});

// --- poller s falešnými časovači ---

function fakeEnv({ visible = true } = {}) {
  const timers = [];
  let visCb = null;
  const env = {
    visible,
    setTimer: (fn, ms) => {
      const t = { fn, ms, cleared: false };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      if (t) t.cleared = true;
    },
    isVisible: () => env.visible,
    onVisibilityChange: (cb) => {
      visCb = cb;
    },
    fireVisibility: () => visCb && visCb(),
    // spustí nejstarší neukončený časovač
    async runNext() {
      const t = timers.find((x) => !x.cleared && !x.done);
      if (!t) return false;
      t.done = true;
      await t.fn();
      return true;
    },
    pending: () => timers.filter((x) => !x.cleared && !x.done),
  };
  return env;
}

const flush = () => new Promise((r) => setImmediate(r));

test('poller: tick se volá v intervalu, když je stránka vidět', async () => {
  const env = fakeEnv();
  let n = 0;
  const p = createPoller({ ...env, tick: async () => n++, intervalMs: 3000 });
  p.start();
  await env.runNext();
  await env.runNext();
  await env.runNext();
  assert.equal(n, 3);
  assert.equal(env.pending()[0].ms, 3000);
  p.stop();
  assert.equal(env.pending().length, 0);
});

test('poller: na pozadí se tick nevolá', async () => {
  const env = fakeEnv({ visible: false });
  let n = 0;
  const p = createPoller({ ...env, tick: async () => n++, intervalMs: 3000 });
  p.start();
  await env.runNext();
  await env.runNext();
  assert.equal(n, 0);
  p.stop();
});

test('poller ticks immediately on resume', async () => {
  const env = fakeEnv({ visible: false });
  let n = 0;
  const p = createPoller({ ...env, tick: async () => n++, intervalMs: 3000 });
  p.start();
  env.visible = true;
  env.fireVisibility();
  await flush();
  assert.equal(n, 1);
  p.stop();
});

test('poller: ticky se nepřekrývají', async () => {
  const env = fakeEnv();
  let running = 0;
  let maxRunning = 0;
  let release;
  const p = createPoller({
    ...env,
    intervalMs: 3000,
    tick: async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((r) => (release = r));
      running--;
    },
  });
  p.start();
  const first = env.runNext(); // tick běží a čeká
  await flush();
  env.fireVisibility(); // pokus o druhý tick během prvního
  await flush();
  assert.equal(maxRunning, 1);
  release();
  await first;
  p.stop();
});

test('poller: chyba v ticku poller nezastaví', async () => {
  const env = fakeEnv();
  let n = 0;
  const p = createPoller({
    ...env,
    intervalMs: 3000,
    tick: async () => {
      n++;
      throw new Error('síť');
    },
  });
  p.start();
  await env.runNext();
  await env.runNext();
  assert.equal(n, 2);
  p.stop();
});

import { decideBeforeSave } from '../js/sync.js';

test('decideBeforeSave: nic se nezměnilo -> save', () => {
  assert.equal(decideBeforeSave('T1', { modifiedTime: 'T1', trashed: false }), 'save');
});

test('decideBeforeSave: změněno jinde -> conflict (nepřepsat)', () => {
  assert.equal(decideBeforeSave('T1', { modifiedTime: 'T2', trashed: false }), 'conflict');
});

test('decideBeforeSave: smazáno nebo v koši -> closed', () => {
  assert.equal(decideBeforeSave('T1', null), 'closed');
  assert.equal(decideBeforeSave('T1', { modifiedTime: 'T1', trashed: true }), 'closed');
});

test('decideBeforeSave: neznám verzi (načtení selhalo) -> conflict, nic nepřepsat', () => {
  assert.equal(decideBeforeSave(null, { modifiedTime: 'T9', trashed: false }), 'conflict');
});
