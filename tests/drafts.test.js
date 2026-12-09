import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDrafts, resolveDraft } from '../js/drafts.js';

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

test('drafts: uložit, načíst, smazat', () => {
  const d = createDrafts(memStorage());
  assert.equal(d.load(), null);
  d.save({ noteId: 'n1', name: 'A', text: 'ahoj', baseModifiedTime: 'T1' });
  assert.deepEqual(d.load(), { noteId: 'n1', name: 'A', text: 'ahoj', baseModifiedTime: 'T1' });
  d.clear();
  assert.equal(d.load(), null);
});

test('drafts: poškozená data -> null', () => {
  const s = memStorage();
  s.setItem('poznamky.draft', '{nejde');
  assert.equal(createDrafts(s).load(), null);
});

test('resolveDraft: poznámka se mezitím nezměnila -> save', () => {
  assert.equal(resolveDraft({ baseModifiedTime: 'T1' }, { exists: true, modifiedTime: 'T1' }), 'save');
});

test('resolveDraft: změnila se jinde -> copy (nic nepřepsat)', () => {
  assert.equal(resolveDraft({ baseModifiedTime: 'T1' }, { exists: true, modifiedTime: 'T2' }), 'copy');
});

test('resolveDraft: poznámka smazaná -> copy', () => {
  assert.equal(resolveDraft({ baseModifiedTime: 'T1' }, { exists: false }), 'copy');
});
