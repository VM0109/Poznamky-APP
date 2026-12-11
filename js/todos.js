// Úkoly (to-do). Ukládají se do souboru Úkoly.json na Drivu.
// Každý úkol má updatedAt, takže změny ze dvou zařízení jdou spojit bez ztráty.

export const TODO_FILE = 'Úkoly.json';

export const TODO_COLORS = [
  '#4f46e5', // fialová
  '#0ea5e9', // modrá
  '#10b981', // zelená
  '#f59e0b', // oranžová
  '#ef4444', // červená
  '#ec4899', // růžová
  '#8b5cf6', // levandulová
  '#64748b', // šedá
];

function newId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function createTodo(text, now = Date.now()) {
  return { id: newId(), text: String(text).trim(), done: false, color: null, due: null, createdAt: now, updatedAt: now };
}

/** Spojí dva seznamy: u každého úkolu vyhraje novější verze (i smazání). */
export function mergeTodos(local = [], remote = []) {
  const map = new Map();
  for (const t of [...remote, ...local]) {
    const cur = map.get(t.id);
    if (!cur || (t.updatedAt || 0) >= (cur.updatedAt || 0)) map.set(t.id, t);
  }
  return [...map.values()];
}

export const TAGS_ID = '__tags__'; // zvláštní položka se jmény štítků (synchronizuje se s úkoly)

const isTask = (t) => t && t.id !== TAGS_ID && !t.deleted;

/** Pro zobrazení: nesplněné podle termínu (bez termínu na konci, pak nejnovější), potom hotové. */
export function sortTodos(list = []) {
  const live = list.filter(isTask);
  const byDue = (a, b) => {
    if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1;
    if (a.due && !b.due) return -1;
    if (!a.due && b.due) return 1;
    return b.createdAt - a.createdAt;
  };
  const open = live.filter((t) => !t.done).sort(byDue);
  const done = live.filter((t) => t.done).sort((a, b) => b.updatedAt - a.updatedAt);
  return [...open, ...done];
}

// ---------- termíny ----------
const toDay = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
};
const WD = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'];

/** Popisek termínu: { label, level: 'overdue'|'today'|'soon'|'later' } nebo null. */
export function dueInfo(due, todayIso) {
  if (!due) return null;
  const diff = toDay(due) - toDay(todayIso);
  const [y, m, d] = due.split('-').map(Number);
  if (diff === 0) return { label: 'dnes', level: 'today' };
  if (diff === 1) return { label: 'zítra', level: 'soon' };
  if (diff === -1) return { label: 'včera', level: 'overdue' };
  if (diff < -1) return { label: `před ${-diff} dny`, level: 'overdue' };
  if (diff <= 6) {
    const wd = WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return { label: `${wd} ${d}. ${m}.`, level: 'later' };
  }
  return { label: `${d}. ${m}.`, level: 'later' };
}

/** Neděle aktuálního týdne (týden začíná pondělím). */
function weekEnd(todayIso) {
  const n = toDay(todayIso);
  const wd = (new Date(n * 86400000).getUTCDay() + 6) % 7; // po = 0
  const end = new Date((n + 6 - wd) * 86400000);
  return end.toISOString().slice(0, 10);
}

/** Filtry: 'all' | 'today' | 'week' | 'done'. */
export function filterTodos(list, filter, todayIso) {
  const sorted = sortTodos(list);
  if (filter === 'done') return sorted.filter((t) => t.done);
  if (filter === 'today') return sorted.filter((t) => !t.done && t.due && t.due <= todayIso);
  if (filter === 'week') {
    const end = weekEnd(todayIso);
    return sorted.filter((t) => !t.done && t.due && t.due <= end);
  }
  return sorted;
}

export function progress(list) {
  const live = list.filter(isTask);
  return { done: live.filter((t) => t.done).length, total: live.length };
}

// ---------- štítky (jména barev) ----------
export function getTags(list) {
  const t = list.find((x) => x.id === TAGS_ID);
  return { ...(t?.tags || {}) };
}

export function setTag(list, color, name, now = Date.now()) {
  const tags = getTags(list);
  const clean = String(name || '').trim().slice(0, 20);
  if (clean) tags[color] = clean;
  else delete tags[color];
  const item = { id: TAGS_ID, tags, updatedAt: now };
  return [...list.filter((x) => x.id !== TAGS_ID), item];
}
