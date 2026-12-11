import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTodo, mergeTodos, sortTodos, TODO_COLORS } from '../js/todos.js';
import { weatherAlerts, weatherText, buildWeatherUrl } from '../js/weather.js';
import { greeting, dateText, factOfDay, FACTS, shouldShowHome } from '../js/welcome.js';
import { mailText, fetchMailCounts } from '../js/gmail.js';
import { monthGrid, eventsByDay, buildEvent, monthRange } from '../js/calendar.js';
import { hasAllScopes } from '../js/auth.js';

// ---------- úkoly ----------
test('createTodo má id, text, barvu a časy', () => {
  const t = createTodo('Koupit pájku', 1000);
  assert.equal(t.text, 'Koupit pájku');
  assert.equal(t.done, false);
  assert.equal(t.createdAt, 1000);
  assert.equal(t.updatedAt, 1000);
  assert.equal(t.color, null);
  assert.ok(t.id.length >= 8);
});

test('mergeTodos: novější verze položky vyhraje, nové z obou stran zůstanou', () => {
  const a = { id: 'a', text: 'A', done: false, updatedAt: 1 };
  const aDone = { ...a, done: true, updatedAt: 5 };
  const b = { id: 'b', text: 'B', done: false, updatedAt: 2 };
  const c = { id: 'c', text: 'C', done: false, updatedAt: 3 };
  const merged = mergeTodos([aDone, b], [a, c]);
  const byId = Object.fromEntries(merged.map((t) => [t.id, t]));
  assert.equal(byId.a.done, true);
  assert.ok(byId.b && byId.c);
});

test('mergeTodos: smazání (deleted) se nepřepíše starší verzí', () => {
  const old = { id: 'a', text: 'A', done: false, updatedAt: 1 };
  const del = { id: 'a', text: 'A', done: false, deleted: true, updatedAt: 2 };
  assert.equal(mergeTodos([old], [del])[0].deleted, true);
  assert.equal(mergeTodos([del], [old])[0].deleted, true);
});

test('sortTodos: nesplněné nahoře (nejnovější první), hotové dole, smazané pryč', () => {
  const list = [
    { id: '1', done: true, createdAt: 3, updatedAt: 3 },
    { id: '2', done: false, createdAt: 1, updatedAt: 1 },
    { id: '3', done: false, createdAt: 2, updatedAt: 2 },
    { id: '4', done: false, deleted: true, createdAt: 4, updatedAt: 4 },
  ];
  assert.deepEqual(sortTodos(list).map((t) => t.id), ['3', '2', '1']);
});

test('TODO_COLORS: aspoň 6 barev ve formátu #rrggbb', () => {
  assert.ok(TODO_COLORS.length >= 6);
  for (const c of TODO_COLORS) assert.match(c, /^#[0-9a-f]{6}$/);
});

// ---------- počasí ----------
const daily = (o) => ({
  time: ['2026-12-09', '2026-12-10'],
  weather_code: [3, 3],
  temperature_2m_max: [2, 1],
  temperature_2m_min: [-2, -3],
  snowfall_sum: [0, 0],
  precipitation_sum: [0, 0],
  wind_gusts_10m_max: [20, 20],
  ...o,
});

test('buildWeatherUrl: Praha, denní hodnoty, pražský čas', () => {
  const u = new URL(buildWeatherUrl());
  assert.equal(u.origin, 'https://api.open-meteo.com');
  assert.equal(u.searchParams.get('timezone'), 'Europe/Prague');
  assert.match(u.searchParams.get('daily'), /snowfall_sum/);
  assert.match(u.searchParams.get('daily'), /wind_gusts_10m_max/);
});

test('weatherAlerts: klidné počasí -> žádné varování', () => {
  assert.deepEqual(weatherAlerts(daily()), []);
});

test('weatherAlerts: sníh a vítr zítra -> sněhová bouře', () => {
  const a = weatherAlerts(daily({ snowfall_sum: [0, 8], wind_gusts_10m_max: [20, 65] }));
  assert.equal(a.length, 1);
  assert.match(a[0], /^Zítra/);
  assert.match(a[0], /sněhová bouře/);
  assert.match(a[0], /8 cm/);
});

test('weatherAlerts: sníh, mráz, náledí, bouřky', () => {
  assert.match(weatherAlerts(daily({ snowfall_sum: [4, 0] }))[0], /^Dnes.*sněžení.*4 cm/);
  assert.match(weatherAlerts(daily({ temperature_2m_min: [-12, 0] }))[0], /silný mráz.*-12/);
  assert.match(weatherAlerts(daily({ weather_code: [67, 3] }))[0], /náledí/);
  assert.match(weatherAlerts(daily({ weather_code: [3, 95] }))[0], /^Zítra.*bouřky/);
});

test('weatherText: dnešek slovy', () => {
  assert.equal(weatherText(daily({ weather_code: [71, 3] })), 'Praha dnes: sněžení, -2 až 2 °C');
});

// ---------- uvítání ----------
test('greeting podle denní doby (pražský čas)', () => {
  assert.equal(greeting(new Date('2026-12-09T07:00:00+01:00')), 'Dobré ráno');
  assert.equal(greeting(new Date('2026-12-09T13:00:00+01:00')), 'Dobré odpoledne');
  assert.equal(greeting(new Date('2026-12-09T19:00:00+01:00')), 'Dobrý večer');
  assert.equal(greeting(new Date('2026-12-09T02:00:00+01:00')), 'Dobrou noc');
});

test('dateText česky', () => {
  assert.equal(dateText(new Date('2026-12-09T12:00:00+01:00')), 'středa 9. prosince');
});

test('factOfDay: stejný den = stejná zajímavost, další den jiná', () => {
  const d1 = new Date('2026-12-09T08:00:00+01:00');
  const d1b = new Date('2026-12-09T22:00:00+01:00');
  const d2 = new Date('2026-12-10T08:00:00+01:00');
  assert.equal(factOfDay(d1), factOfDay(d1b));
  assert.notEqual(factOfDay(d1), factOfDay(d2));
  assert.ok(FACTS.length >= 30);
});

test('shouldShowHome: po víc než hodině ano', () => {
  const now = 10_000_000;
  assert.equal(shouldShowHome(null, now), true);
  assert.equal(shouldShowHome(now - 3600_001, now), true);
  assert.equal(shouldShowHome(now - 60_000, now), false);
});

// ---------- maily ----------
test('mailText: české tvary', () => {
  assert.equal(mailText(0, 0), 'Nemáte žádné nové nepřečtené maily.');
  assert.equal(mailText(1, 1), 'Máte 1 nový nepřečtený mail, je důležitý.');
  assert.equal(mailText(1, 0), 'Máte 1 nový nepřečtený mail, není důležitý.');
  assert.equal(mailText(3, 1), 'Máte 3 nové nepřečtené maily, důležitý je 1.');
  assert.equal(mailText(7, 2), 'Máte 7 nových nepřečtených mailů, důležité jsou 2.');
  assert.equal(mailText(12, 5), 'Máte 12 nových nepřečtených mailů, důležitých je 5.');
  assert.equal(mailText(4, 0), 'Máte 4 nové nepřečtené maily, žádný není důležitý.');
});

test('fetchMailCounts čte štítky INBOX a IMPORTANT', async () => {
  const urls = [];
  const request = async (url) => {
    urls.push(url);
    return url.endsWith('/INBOX') ? { messagesUnread: 7 } : { messagesUnread: 2 };
  };
  assert.deepEqual(await fetchMailCounts({ request }), { unread: 7, important: 2 });
  assert.deepEqual(urls, [
    'https://gmail.googleapis.com/gmail/v1/users/me/labels/INBOX',
    'https://gmail.googleapis.com/gmail/v1/users/me/labels/IMPORTANT',
  ]);
});

// ---------- kalendář ----------
test('monthGrid: prosinec 2026 začíná pondělím 30. 11., celé týdny', () => {
  const g = monthGrid(2026, 12);
  assert.equal(g[0][0].iso, '2026-11-30');
  assert.equal(g[0][0].inMonth, false);
  assert.equal(g[0][1].iso, '2026-12-01');
  assert.equal(g.length, 5);
  assert.equal(g[4][6].iso, '2027-01-03');
  for (const w of g) assert.equal(w.length, 7);
});

test('monthRange: od pondělí první mřížky do konce poslední', () => {
  const r = monthRange(2026, 12);
  assert.equal(r.timeMin, '2026-11-30T00:00:00+01:00');
  assert.equal(r.timeMax, '2027-01-04T00:00:00+01:00');
});

test('eventsByDay: vícedenní celodenní akce na všech dnech (konec je exkluzivní)', () => {
  const m = eventsByDay([
    { summary: 'Hory', start: { date: '2026-12-10' }, end: { date: '2026-12-13' } },
    { summary: 'Brigáda', start: { dateTime: '2026-12-10T09:00:00+01:00' }, end: { dateTime: '2026-12-10T17:00:00+01:00' } },
  ]);
  assert.deepEqual(Object.keys(m).sort(), ['2026-12-10', '2026-12-11', '2026-12-12']);
  assert.equal(m['2026-12-10'].length, 2);
});

test('buildEvent: celodenní akce', () => {
  assert.deepEqual(buildEvent({ title: ' Maturita ', date: '2027-05-20', allDay: true }), {
    summary: 'Maturita',
    start: { date: '2027-05-20' },
    end: { date: '2027-05-21' },
  });
});

test('buildEvent: akce s časem, konec dřív než začátek -> +1 h', () => {
  const e = buildEvent({ title: 'Zubař', date: '2026-12-31', allDay: false, from: '23:30', to: '10:00' });
  assert.deepEqual(e.start, { dateTime: '2026-12-31T23:30:00', timeZone: 'Europe/Prague' });
  assert.deepEqual(e.end, { dateTime: '2027-01-01T00:30:00', timeZone: 'Europe/Prague' });
});

test('buildEvent: prázdný název -> (bez názvu)', () => {
  assert.equal(buildEvent({ title: '  ', date: '2026-12-31', allDay: true }).summary, '(bez názvu)');
});

// ---------- oprávnění ----------
test('hasAllScopes', () => {
  assert.equal(hasAllScopes('a b c', 'a c'), true);
  assert.equal(hasAllScopes('a b', 'a c'), false);
  assert.equal(hasAllScopes(undefined, 'a'), false);
});

import { weekText } from '../js/welcome.js';
test('weekText: ISO týden', () => {
  assert.equal(weekText(new Date('2026-12-11T10:00:00+01:00')), 'Týden 50 · 2026');
  assert.equal(weekText(new Date('2027-01-01T10:00:00+01:00')), 'Týden 53 · 2026');
  assert.equal(weekText(new Date('2026-01-01T10:00:00+01:00')), 'Týden 1 · 2026');
});
