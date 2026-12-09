// Nadcházející akce z hlavního Google Kalendáře (jen čtení).
import { CAL_DAYS, CAL_MAX, TIME_ZONE } from './config.js';

const API = 'https://www.googleapis.com/calendar/v3';

export async function fetchUpcoming({ request, now = new Date() }) {
  const timeMax = new Date(now.getTime() + CAL_DAYS * 86400000);
  const params = new URLSearchParams({
    timeMin: now.toISOString(),
    timeMax: timeMax.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: String(CAL_MAX),
  });
  const r = await request(`${API}/calendars/primary/events?${params}`);
  return r.items || [];
}

// ---------- měsíční kalendář a přidávání akcí ----------

const pad = (n) => String(n).padStart(2, '0');
const isoDay = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

/** Posune den (YYYY-MM-DD) o n dní. */
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return isoDay(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Mřížka měsíce po týdnech (pondělí–neděle). */
export function monthGrid(year, month) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const shift = (first.getUTCDay() + 6) % 7; // pondělí = 0
  let iso = addDays(isoDay(year, month, 1), -shift);
  const weeks = [];
  do {
    const week = [];
    for (let i = 0; i < 7; i++) {
      const [y, m, d] = iso.split('-').map(Number);
      week.push({ iso, day: d, inMonth: y === year && m === month });
      iso = addDays(iso, 1);
    }
    weeks.push(week);
  } while (Number(iso.slice(5, 7)) === month && Number(iso.slice(0, 4)) === year);
  return weeks;
}

const offsetFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Posun pražského času od UTC pro daný den, např. "+01:00" nebo "+02:00". */
function pragueOffset(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d, 12);
  const p = Object.fromEntries(offsetFmt.formatToParts(new Date(utc)).map((x) => [x.type, x.value]));
  const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  const min = Math.round((local - utc) / 60000);
  const sign = min >= 0 ? '+' : '-';
  return `${sign}${pad(Math.floor(Math.abs(min) / 60))}:${pad(Math.abs(min) % 60)}`;
}

export function monthRange(year, month) {
  const g = monthGrid(year, month);
  const start = g[0][0].iso;
  const end = addDays(g[g.length - 1][6].iso, 1);
  return { timeMin: `${start}T00:00:00${pragueOffset(start)}`, timeMax: `${end}T00:00:00${pragueOffset(end)}` };
}

export async function fetchRange({ request, timeMin, timeMax }) {
  const params = new URLSearchParams({
    timeMin,
    timeMax,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '250',
  });
  const r = await request(`${API}/calendars/primary/events?${params}`);
  return r.items || [];
}

const dayOf = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** { 'YYYY-MM-DD': [akce…] } – celodenní vícedenní akce na každém svém dni. */
export function eventsByDay(events) {
  const map = {};
  const add = (iso, ev) => (map[iso] ||= []).push(ev);
  for (const ev of events) {
    if (ev.start?.date) {
      const end = ev.end?.date || addDays(ev.start.date, 1);
      for (let d = ev.start.date; d < end; d = addDays(d, 1)) add(d, ev);
    } else if (ev.start?.dateTime) {
      add(dayOf.format(new Date(ev.start.dateTime)), ev);
    }
  }
  return map;
}

/** Sestaví akci pro Google Kalendář z formuláře. */
export function buildEvent({ title, date, allDay, from = '09:00', to = '' }) {
  const summary = String(title || '').trim() || '(bez názvu)';
  if (allDay) return { summary, start: { date }, end: { date: addDays(date, 1) } };

  const toMin = (t) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };
  const startMin = toMin(from);
  let endMin = to ? toMin(to) : startMin + 60;
  if (endMin <= startMin) endMin = startMin + 60;
  const endDate = addDays(date, Math.floor(endMin / 1440));
  const e = endMin % 1440;
  return {
    summary,
    start: { dateTime: `${date}T${from}:00`, timeZone: TIME_ZONE },
    end: { dateTime: `${endDate}T${pad(Math.floor(e / 60))}:${pad(e % 60)}:00`, timeZone: TIME_ZONE },
  };
}

export async function createEvent({ request, event }) {
  return request(`${API}/calendars/primary/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
  });
}
