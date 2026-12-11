// Hlavní stránka (Domů): uvítání + počasí, maily, úkoly, měsíční kalendář, nadcházející akce.
import { SCOPE_CALENDAR, SCOPE_GMAIL, CAL_REFRESH_MS, TIME_ZONE } from './config.js';
import { AuthError, NetworkError } from './api.js';
import { greeting, dateText, factOfDay, weekText, NEWS_LINKS } from './welcome.js';
import { fetchWeather, weatherText, weatherAlerts } from './weather.js';
import { fetchMailCounts, mailText } from './gmail.js';
import { fetchCrypto, formatUsd, formatChange, changeClass, MARKET_LINKS } from './markets.js';
import { TODO_FILE, TODO_COLORS, createTodo, mergeTodos, sortTodos } from './todos.js';
import {
  fetchUpcoming,
  fetchRange,
  monthGrid,
  monthRange,
  eventsByDay,
  buildEvent,
  createEvent,
  addDays,
} from './calendar.js';
import { formatEvent } from './util.js';

const WEATHER_REFRESH_MS = 30 * 60 * 1000;
const CRYPTO_REFRESH_MS = 5 * 60 * 1000;
const TODO_CACHE = 'poznamky.todos';
const TODO_SAVE_MS = 400;
const TOMBSTONE_KEEP_MS = 30 * 86400000;

const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date()
  );
const timeFmt = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE });
const monthFmt = new Intl.DateTimeFormat('cs-CZ', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function createHome({ $, el, request, drive, auth, toast, ask, handleError }) {
  const H = {
    rootId: null,
    todoFileId: null,
    todoBase: null,
    todos: [],
    todoSaving: false,
    todoAgain: false,
    todoTimer: null,
    openPalette: null,
    calYear: 0,
    calMonth: 0,
    calSelected: todayIso(),
    monthEvents: {},
    loadedAt: 0,
    weatherAt: 0,
    cryptoAt: 0,
  };

  const clockFmt = new Intl.DateTimeFormat('cs-CZ', { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE });
  function tickClock() {
    $('#clock').textContent = clockFmt.format(new Date());
  }

  // ---------- uvítání + počasí ----------
  function renderWelcome() {
    const now = new Date();
    $('#welcome-title').textContent = `${greeting(now)} 👋`;
    $('#welcome-date').textContent = dateText(now);
    $('#fact').textContent = factOfDay(now);
    tickClock();
    const pill = $('#date-pill');
    if (pill) pill.textContent = weekText(now);
    $('#news-links').replaceChildren(
      ...NEWS_LINKS.map((l) => el('a', { href: l.url, target: '_blank', rel: 'noopener' }, l.title))
    );
    const chip = (l) => el('a', { class: 'btn small', href: l.url, target: '_blank', rel: 'noopener' }, l.title);
    $('#stock-links').replaceChildren(...MARKET_LINKS.stocks.map(chip));
    $('#crypto-links').replaceChildren(...MARKET_LINKS.crypto.map(chip));
  }

  async function loadWeather() {
    try {
      const daily = await fetchWeather();
      H.weatherAt = Date.now();
      $('#weather-line').textContent = weatherText(daily);
      const alerts = weatherAlerts(daily);
      $('#weather-alerts').replaceChildren(...alerts.map((a) => el('li', {}, `⚠️ ${a}`)));
    } catch {
      $('#weather-line').textContent = 'Počasí se teď nepodařilo načíst.';
      $('#weather-alerts').replaceChildren();
    }
  }

  // ---------- trhy ----------
  async function loadCrypto() {
    const ul = $('#crypto-list');
    try {
      const coins = await fetchCrypto();
      H.cryptoAt = Date.now();
      $('#crypto-time').textContent = clockFmt.format(new Date());
      ul.replaceChildren(
        ...coins.map((c) =>
          el(
            'li',
            { title: c.name },
            el('span', { class: 'sym' }, c.symbol),
            el('span', { class: 'price' }, formatUsd(c.usd)),
            el('span', { class: `chg ${changeClass(c.change)}` }, formatChange(c.change))
          )
        )
      );
    } catch {
      ul.replaceChildren(el('li', { class: 'muted' }, 'Ceny se teď nepodařilo načíst.'));
    }
  }

  // ---------- maily ----------
  async function loadMail() {
    const p = $('#mail-text');
    const num = $('#mail-num');
    if (!auth.granted(SCOPE_GMAIL)) {
      num.textContent = '–';
      p.textContent = 'Počet mailů uvidíš, když při přihlášení povolíš Gmail (odhlas se a přihlas znovu).';
      return;
    }
    try {
      const { unread, important } = await fetchMailCounts({ request });
      p.textContent = mailText(unread, important);
      num.textContent = String(unread);
      const imp = Math.min(important, unread);
      const chip = $('#mail-imp');
      chip.hidden = unread === 0;
      chip.textContent = imp ? `${imp} důležit${imp === 1 ? 'ý' : imp <= 4 ? 'é' : 'ých'}` : 'nic důležitého';
      chip.className = `chip ${imp ? 'warn' : 'ok'}`;
    } catch (err) {
      if (err instanceof AuthError) return;
      if (err instanceof NetworkError) p.textContent = 'Bez internetu – počet mailů nevím.';
      else if (/has not been used|disabled/i.test(err.message))
        p.textContent = 'Gmail API není zapnuté v Google Cloud (viz README).';
      else p.textContent = 'Počet mailů se nepodařilo načíst.';
    }
  }

  // ---------- úkoly ----------
  function cacheTodos() {
    try {
      localStorage.setItem(TODO_CACHE, JSON.stringify(H.todos));
    } catch {
      /* nevadí */
    }
  }

  function parseTodos(text) {
    try {
      const v = JSON.parse(text || '[]');
      return Array.isArray(v) ? v.filter((t) => t && t.id) : [];
    } catch {
      return [];
    }
  }

  async function initTodos(rootFiles) {
    try {
      H.todos = parseTodos(localStorage.getItem(TODO_CACHE));
    } catch {
      H.todos = [];
    }
    renderTodos();
    let f = rootFiles.find((x) => x.name === TODO_FILE && x.mimeType === 'application/json');
    if (!f) f = await drive.createFile(TODO_FILE, H.rootId, '[]', 'application/json');
    H.todoFileId = f.id;
    await reloadTodos();
  }

  async function reloadTodos() {
    if (!H.todoFileId || H.todoSaving) return;
    const { text, modifiedTime } = await drive.readText(H.todoFileId);
    const remote = parseTodos(text);
    const merged = mergeTodos(H.todos, remote);
    H.todoBase = modifiedTime;
    const localNewer = JSON.stringify(sortTodos(merged)) !== JSON.stringify(sortTodos(remote));
    H.todos = merged;
    cacheTodos();
    renderTodos();
    if (localNewer) scheduleTodoSave(); // mám tu něco, co na Drivu ještě není
  }

  function scheduleTodoSave() {
    clearTimeout(H.todoTimer);
    H.todoTimer = setTimeout(saveTodos, TODO_SAVE_MS);
  }

  async function saveTodos() {
    H.todoTimer = null;
    if (!H.todoFileId) return;
    if (H.todoSaving) {
      H.todoAgain = true;
      return;
    }
    H.todoSaving = true;
    try {
      // vždy nejdřív načíst verzi z Drivu a spojit – nic se nepřepíše
      const { text } = await drive.readText(H.todoFileId);
      const cutoff = Date.now() - TOMBSTONE_KEEP_MS;
      const merged = mergeTodos(H.todos, parseTodos(text)).filter((t) => !(t.deleted && t.updatedAt < cutoff));
      const r = await drive.saveText(H.todoFileId, JSON.stringify(merged), 'application/json');
      H.todos = merged;
      H.todoBase = r.modifiedTime;
      cacheTodos();
      renderTodos();
    } catch (err) {
      handleError(err);
    } finally {
      H.todoSaving = false;
      if (H.todoAgain) {
        H.todoAgain = false;
        saveTodos();
      }
    }
  }

  function updateTodo(id, patch) {
    H.todos = H.todos.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: Date.now() } : t));
    cacheTodos();
    renderTodos();
    scheduleTodoSave();
  }

  function addTodo(text) {
    if (!text.trim()) return;
    H.todos = [...H.todos, createTodo(text)];
    cacheTodos();
    renderTodos();
    scheduleTodoSave();
  }

  function todoItem(t) {
    const li = el('li', { class: `todo${t.done ? ' done' : ''}` });
    if (t.color) li.style.setProperty('--c', t.color);
    const check = el('input', { type: 'checkbox', 'aria-label': 'Splněno' });
    check.checked = t.done;
    check.addEventListener('change', () => updateTodo(t.id, { done: check.checked }));
    const text = el('span', { class: 'todo-text', title: 'Klikni pro úpravu' }, t.text);
    text.addEventListener('click', async () => {
      const v = await ask({ title: 'Upravit úkol', value: t.text, okText: 'Uložit' });
      if (v && v !== t.text) updateTodo(t.id, { text: v });
    });
    const dot = el('button', { class: 'color-dot', type: 'button', 'aria-label': 'Barva úkolu' });
    dot.addEventListener('click', () => {
      H.openPalette = H.openPalette === t.id ? null : t.id;
      renderTodos();
    });
    const del = el('button', { class: 'del', type: 'button', 'aria-label': 'Smazat úkol' }, '✕');
    del.addEventListener('click', () => updateTodo(t.id, { deleted: true }));
    li.append(el('label', { class: 'todo-check' }, check), text, dot, del);

    if (H.openPalette === t.id) {
      const pal = el('div', { class: 'palette' });
      for (const c of [null, ...TODO_COLORS]) {
        const b = el('button', {
          type: 'button',
          class: `swatch${(t.color || null) === c ? ' sel' : ''}${c ? '' : ' none'}`,
          'aria-label': c ? `Barva ${c}` : 'Bez barvy',
        });
        if (c) b.style.background = c;
        b.addEventListener('click', () => {
          H.openPalette = null;
          updateTodo(t.id, { color: c });
        });
        pal.append(b);
      }
      li.append(pal);
    }
    return li;
  }

  function renderTodos() {
    const list = sortTodos(H.todos);
    const open = list.filter((t) => !t.done);
    const done = list.filter((t) => t.done);
    $('#todo-count').textContent = open.length ? `zbývá ${open.length}` : 'vše hotovo 🎉';
    const items = open.map(todoItem);
    if (!list.length) items.push(el('li', { class: 'muted empty-todo' }, 'Zatím žádné úkoly.'));
    if (done.length) {
      items.push(el('li', { class: 'todo-sep muted' }, `Hotovo (${done.length})`));
      items.push(...done.map(todoItem));
    }
    $('#todo-list').replaceChildren(...items);
  }

  // ---------- měsíční kalendář ----------
  async function loadMonth() {
    const y = H.calYear;
    const m = H.calMonth;
    $('#cal-title').textContent = monthFmt.format(new Date(Date.UTC(y, m - 1, 1)));
    renderMonth();
    try {
      const events = await fetchRange({ request, ...monthRange(y, m) });
      if (y !== H.calYear || m !== H.calMonth) return;
      H.monthEvents = eventsByDay(events);
      renderMonth();
    } catch (err) {
      if (!(err instanceof AuthError)) $('#cal-day').replaceChildren(el('p', { class: 'muted' }, 'Kalendář se nepodařilo načíst.'));
    }
  }

  function renderMonth() {
    const today = todayIso();
    const grid = $('#cal-grid');
    const cells = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'].map((d) => el('div', { class: 'cal-wd' }, d));
    for (const week of monthGrid(H.calYear, H.calMonth)) {
      for (const day of week) {
        const evs = H.monthEvents[day.iso] || [];
        const cls = ['cal-cell'];
        if (!day.inMonth) cls.push('out');
        if (day.iso === today) cls.push('today');
        if (day.iso === H.calSelected) cls.push('sel');
        const dots = el('span', { class: 'dots' }, ...evs.slice(0, 3).map(() => el('i')));
        const b = el('button', { type: 'button', class: cls.join(' '), 'aria-label': day.iso }, el('span', {}, String(day.day)), dots);
        b.addEventListener('click', () => {
          H.calSelected = day.iso;
          renderMonth();
        });
        cells.push(b);
      }
    }
    grid.replaceChildren(...cells);
    renderDay();
  }

  function renderDay() {
    const evs = H.monthEvents[H.calSelected] || [];
    const [y, m, d] = H.calSelected.split('-').map(Number);
    const head = el('div', { class: 'cal-day-head' }, `${d}. ${m}. ${y}`);
    const items = evs.map((ev) => {
      const when = ev.start?.dateTime ? timeFmt.format(new Date(ev.start.dateTime)) : 'celý den';
      const href = /^https:\/\//.test(ev.htmlLink || '') ? ev.htmlLink : 'https://calendar.google.com/';
      return el('a', { class: 'cal-ev', href, target: '_blank', rel: 'noopener' }, el('span', { class: 'when' }, when), ` ${ev.summary || '(bez názvu)'}`);
    });
    $('#cal-day').replaceChildren(head, ...(items.length ? items : [el('p', { class: 'muted small' }, 'Žádné akce.')]));
  }

  function moveMonth(delta) {
    let m = H.calMonth + delta;
    let y = H.calYear;
    if (m < 1) {
      m = 12;
      y--;
    }
    if (m > 12) {
      m = 1;
      y++;
    }
    H.calYear = y;
    H.calMonth = m;
    H.monthEvents = {};
    loadMonth();
  }

  async function loadUpcoming() {
    const ul = $('#cal-list');
    try {
      const items = await fetchUpcoming({ request });
      if (!items.length) {
        ul.replaceChildren(el('li', { class: 'muted' }, 'Žádné akce na 14 dní.'));
        return;
      }
      const now = new Date();
      ul.replaceChildren(
        ...items.map((ev) => {
          const { title, when } = formatEvent(ev, now);
          const href = /^https:\/\//.test(ev.htmlLink || '') ? ev.htmlLink : 'https://calendar.google.com/';
          return el('li', {}, el('a', { href, target: '_blank', rel: 'noopener' }, el('div', {}, title), el('div', { class: 'when' }, when)));
        })
      );
    } catch (err) {
      if (err instanceof AuthError) return;
      ul.replaceChildren(el('li', { class: 'muted' }, err.status === 403 ? 'Kalendář není povolený – odhlas se a při přihlášení ho povol.' : 'Kalendář se nepodařilo načíst.'));
    }
  }

  // --- přidání akce ---
  function openEventDialog() {
    if (!auth.granted(SCOPE_CALENDAR)) {
      toast('Pro přidávání akcí povol při přihlášení Kalendář (odhlas se a přihlas znovu).');
      return;
    }
    $('#ev-title').value = '';
    $('#ev-date').value = H.calSelected;
    $('#ev-allday').checked = false;
    $('#ev-from').value = '09:00';
    $('#ev-to').value = '10:00';
    $('#ev-times').hidden = false;
    const dlg = $('#dlg-event');
    dlg.returnValue = '';
    dlg.showModal();
    $('#ev-title').focus();
  }

  async function submitEvent() {
    const event = buildEvent({
      title: $('#ev-title').value,
      date: $('#ev-date').value,
      allDay: $('#ev-allday').checked,
      from: $('#ev-from').value || '09:00',
      to: $('#ev-to').value,
    });
    try {
      await createEvent({ request, event });
      toast('Akce je v Google Kalendáři – uvidíš ji i v mobilu.');
      const [y, m] = $('#ev-date').value.split('-').map(Number);
      H.calYear = y;
      H.calMonth = m;
      H.calSelected = $('#ev-date').value;
      await Promise.all([loadMonth(), loadUpcoming()]);
    } catch (err) {
      if (err.status === 403) toast('Kalendář nemá oprávnění k zápisu – odhlas se a při přihlášení ho povol.');
      else handleError(err);
    }
  }

  function bind() {
    $('#todo-form').addEventListener('submit', (e) => {
      e.preventDefault();
      addTodo($('#todo-input').value);
      $('#todo-input').value = '';
    });
    $('#cal-prev').addEventListener('click', () => moveMonth(-1));
    $('#cal-next').addEventListener('click', () => moveMonth(1));
    $('#cal-add').addEventListener('click', openEventDialog);
    $('#ev-allday').addEventListener('change', () => ($('#ev-times').hidden = $('#ev-allday').checked));
    $('#dlg-event').addEventListener('close', () => {
      if ($('#dlg-event').returnValue === 'ok') submitEvent();
    });
  }

  return {
    async init({ rootId, rootFiles }) {
      H.rootId = rootId;
      const [y, m] = todayIso().split('-').map(Number);
      H.calYear = y;
      H.calMonth = m;
      bind();
      setInterval(tickClock, 10000);
      renderWelcome();
      try {
        await initTodos(rootFiles);
      } catch (err) {
        handleError(err);
      }
    },

    /** Obnoví všechno, co může být zastaralé (volá se při zobrazení Domů). */
    refresh(force = false) {
      renderWelcome();
      if (force || Date.now() - H.loadedAt > CAL_REFRESH_MS) {
        H.loadedAt = Date.now();
        loadMail();
        loadUpcoming();
        loadMonth();
      }
      if (force || Date.now() - H.weatherAt > WEATHER_REFRESH_MS) loadWeather();
      if (force || Date.now() - H.cryptoAt > CRYPTO_REFRESH_MS) loadCrypto();
    },

    isTodoFile: (id) => id === H.todoFileId,

    async onTodoChange(change) {
      if (change.modifiedTime && change.modifiedTime === H.todoBase) return; // moje uložení
      await reloadTodos();
    },
  };
}

export { addDays };
