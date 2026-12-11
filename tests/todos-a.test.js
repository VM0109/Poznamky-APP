import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueInfo, filterTodos, progress, sortTodos, getTags, setTag, TAGS_ID, mergeTodos } from '../js/todos.js';

const T = '2026-12-11'; // pátek

test('dueInfo: dnes / zítra / včera / před N dny / den v týdnu / datum', () => {
  assert.deepEqual(dueInfo('2026-12-11', T), { label: 'dnes', level: 'today' });
  assert.deepEqual(dueInfo('2026-12-12', T), { label: 'zítra', level: 'soon' });
  assert.deepEqual(dueInfo('2026-12-10', T), { label: 'včera', level: 'overdue' });
  assert.deepEqual(dueInfo('2026-12-08', T), { label: 'před 3 dny', level: 'overdue' });
  assert.deepEqual(dueInfo('2026-12-15', T), { label: 'út 15. 12.', level: 'later' });
  assert.deepEqual(dueInfo('2027-01-20', T), { label: '20. 1.', level: 'later' });
  assert.equal(dueInfo(null, T), null);
});

const base = (o) => ({ id: o.id, text: o.id, done: false, createdAt: 1, updatedAt: 1, due: null, ...o });
const list = [
  base({ id: 'late', due: '2026-12-09' }),
  base({ id: 'today', due: '2026-12-11' }),
  base({ id: 'sun', due: '2026-12-13' }),
  base({ id: 'next', due: '2026-12-14' }),
  base({ id: 'none' }),
  base({ id: 'done', done: true, due: '2026-12-11' }),
  base({ id: 'gone', deleted: true }),
  { id: TAGS_ID, tags: {}, updatedAt: 1 },
];

test('filterTodos: Dnes = do dneška včetně prošlých, nesplněné', () => {
  assert.deepEqual(filterTodos(list, 'today', T).map((t) => t.id), ['late', 'today']);
});

test('filterTodos: Tento týden = do neděle', () => {
  assert.deepEqual(filterTodos(list, 'week', T).map((t) => t.id), ['late', 'today', 'sun']);
});

test('filterTodos: Hotové a Vše', () => {
  assert.deepEqual(filterTodos(list, 'done', T).map((t) => t.id), ['done']);
  assert.deepEqual(filterTodos(list, 'all', T).map((t) => t.id), ['late', 'today', 'sun', 'next', 'none', 'done']);
});

test('sortTodos: podle termínu, bez termínu na konci, štítky a smazané pryč', () => {
  assert.deepEqual(sortTodos(list).map((t) => t.id), ['late', 'today', 'sun', 'next', 'none', 'done']);
});

test('progress: hotovo / celkem (bez smazaných a štítků)', () => {
  assert.deepEqual(progress(list), { done: 1, total: 6 });
});

test('štítky: pojmenování barvy, synchronizuje se jako položka', () => {
  let l = setTag([], '#f59e0b', 'škola', 5);
  assert.deepEqual(getTags(l), { '#f59e0b': 'škola' });
  l = setTag(l, '#10b981', ' brigáda ', 6);
  l = setTag(l, '#f59e0b', '', 7); // prázdné = smazat
  assert.deepEqual(getTags(l), { '#10b981': 'brigáda' });
  const merged = mergeTodos(l, setTag([], '#ef4444', 'staré', 1));
  assert.deepEqual(getTags(merged), { '#10b981': 'brigáda' }); // novější vyhraje
});
