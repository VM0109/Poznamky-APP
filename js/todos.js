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
  return { id: newId(), text: String(text).trim(), done: false, color: null, createdAt: now, updatedAt: now };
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

/** Pro zobrazení: nesplněné (nejnovější nahoře), pak hotové; smazané skryté. */
export function sortTodos(list = []) {
  const live = list.filter((t) => !t.deleted);
  const open = live.filter((t) => !t.done).sort((a, b) => b.createdAt - a.createdAt);
  const done = live.filter((t) => t.done).sort((a, b) => b.updatedAt - a.updatedAt);
  return [...open, ...done];
}
