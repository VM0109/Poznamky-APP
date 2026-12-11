// Hlavní stránka (Domů): uvítání + počasí, maily, úkoly, měsíční kalendář, nadcházející akce.
import { SCOPE_CALENDAR, SCOPE_GMAIL, CAL_REFRESH_MS, TIME_ZONE, MAIL_RECENT } from './config.js';
import { AuthError, NetworkError } from './api.js';
import { greeting, dateText, factOfDay, weekText, NEWS_LINKS } from './welcome.js';
import { fetchWeather, weatherText, weatherAlerts } from './weather.js';
import { fetchRecentCounts, mailText } from './gmail.js';
import { fetchChart, chartGeometry, periodChange } from './chart.js';
import { fetchNews, pickHourly } from './news.js';
import { fetchCrypto, formatUsd, formatChange, changeClass, MARKET_LINKS, COINS } from './markets.js';
import { TODO_FILE, TODO_COLORS, createTodo, mergeTodos, dueInfo, filterTodos, progress, getTags, setTag } from './todos.js';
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
    todoFilter: localStorage.getItem('poznamky.todoFilter') || 'all',
    calYear: 0,
    calMonth: 0,
    calSelected: todayIso(),
    monthEvents: {},
    loadedAt: 0,
    weatherAt: 0,
    cryptoAt: 0,
    news: [],
    newsLang: null,
    newsAt: 0,
    newsHour: null,
    chartCoin: 'bitcoin',
    chartCache: {},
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
        ...coins.map((c) => {
          const li = el(
            'li',
            { class: 'clickable', title: `${c.name} – graf za 3 měsíce`, tabindex: '0', role: 'button' },
            el('span', { class: 'sym' }, c.symbol),
            el('span', { class: 'price' }, formatUsd(c.usd)),
            el('span', { class: `chg ${changeClass(c.change)}` }, formatChange(c.change))
          );
          li.addEventListener('click', () => openChart(c.id));
          li.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openChart(c.id);
            }
          });
          return li;
        })
      );
    } catch {
      ul.replaceChildren(el('li', { class: 'muted' }, 'Ceny se teď nepodařilo načíst.'));
    }
  }

  // ---------- graf 3 měsíce ----------
  const SVGNS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs = {}) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const shortDate = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: TIME_ZONE });

  function renderTabs() {
    $('#chart-tabs').replaceChildren(
      ...COINS.map((c) => {
        const b = el('button', { type: 'button', class: `btn small${c.id === H.chartCoin ? ' primary' : ''}`, role: 'tab' }, c.symbol);
        b.addEventListener('click', () => openChart(c.id));
        return b;
      })
    );
  }

  async function openChart(coinId) {
    H.chartCoin = coinId;
    const dlg = $('#dlg-chart');
    if (!dlg.open) dlg.showModal();
    renderTabs();
    const box = $('#chart-box');
    $('#chart-price').textContent = '';
    $('#chart-chg').textContent = '';
    $('#chart-from').textContent = '';
    $('#chart-to').textContent = '';
    box.replaceChildren(el('p', { class: 'muted' }, 'Načítám…'));
    try {
      const cached = H.chartCache[coinId];
      const points = cached && Date.now() - cached.at < 10 * 60000 ? cached.points : await fetchChart(coinId);
      H.chartCache[coinId] = { at: cached?.at && cached.points === points ? cached.at : Date.now(), points };
      if (H.chartCoin !== coinId) return;
      drawChart(points);
    } catch {
      box.replaceChildren(el('p', { class: 'muted' }, 'Graf se teď nepodařilo načíst (CoinGecko). Zkus to za chvíli.'));
    }
  }

  function drawChart(points) {
    const box = $('#chart-box');
    if (points.length < 2) {
      box.replaceChildren(el('p', { class: 'muted' }, 'Málo dat pro graf.'));
      return;
    }
    const W = 640;
    const Hh = 260;
    const P = 14;
    const g = chartGeometry(points, W, Hh, P);
    const chg = periodChange(points);
    const last = points[points.length - 1];
    $('#chart-price').textContent = formatUsd(last.p);
    const chip = $('#chart-chg');
    chip.textContent = formatChange(chg);
    chip.className = `chip ${changeClass(chg) === 'down' ? 'down' : 'ok'}`;
    $('#chart-from').textContent = shortDate.format(new Date(points[0].t));
    $('#chart-to').textContent = shortDate.format(new Date(last.t));

    const up = chg >= 0;
    const col = up ? '#4ade80' : '#fb7185';
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${Hh}`, class: 'chart-svg', role: 'img', 'aria-label': 'Graf ceny za 3 měsíce' });
    const defs = svgEl('defs');
    const grad = svgEl('linearGradient', { id: 'chartFill', x1: '0', y1: '0', x2: '0', y2: '1' });
    grad.append(svgEl('stop', { offset: '0%', 'stop-color': col, 'stop-opacity': '0.35' }), svgEl('stop', { offset: '100%', 'stop-color': col, 'stop-opacity': '0' }));
    defs.append(grad);
    svg.append(defs);
    for (let i = 1; i < 4; i++) {
      const y = P + (i / 4) * (Hh - 2 * P);
      svg.append(svgEl('line', { x1: P, x2: W - P, y1: y, y2: y, class: 'chart-grid' }));
    }
    svg.append(svgEl('path', { d: g.area, fill: 'url(#chartFill)' }));
    svg.append(svgEl('path', { d: g.line, fill: 'none', stroke: col, 'stroke-width': '2.2', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    const maxLbl = svgEl('text', { x: W - P, y: P + 12, 'text-anchor': 'end', class: 'chart-lbl' });
    maxLbl.textContent = `max ${formatUsd(g.max)}`;
    const minLbl = svgEl('text', { x: W - P, y: Hh - P - 4, 'text-anchor': 'end', class: 'chart-lbl' });
    minLbl.textContent = `min ${formatUsd(g.min)}`;
    svg.append(maxLbl, minLbl);

    // ukazatel při najetí / dotyku
    const vline = svgEl('line', { y1: P, y2: Hh - P, class: 'chart-cursor', visibility: 'hidden' });
    const dot = svgEl('circle', { r: '4.5', fill: col, stroke: '#0c0a1c', 'stroke-width': '2', visibility: 'hidden' });
    svg.append(vline, dot);
    const tip = el('div', { class: 'chart-tip', hidden: '' });
    const move = (ev) => {
      const rect = svg.getBoundingClientRect();
      const x = ((ev.clientX - rect.left) / rect.width) * W;
      let i = 0;
      for (let k = 1; k < g.xy.length; k++) if (Math.abs(g.xy[k][0] - x) < Math.abs(g.xy[i][0] - x)) i = k;
      const [px, py] = g.xy[i];
      vline.setAttribute('x1', px);
      vline.setAttribute('x2', px);
      dot.setAttribute('cx', px);
      dot.setAttribute('cy', py);
      vline.setAttribute('visibility', 'visible');
      dot.setAttribute('visibility', 'visible');
      tip.hidden = false;
      tip.textContent = `${shortDate.format(new Date(points[i].t))} · ${formatUsd(points[i].p)}`;
      const left = (px / W) * rect.width;
      tip.style.left = `${Math.min(Math.max(left, 70), rect.width - 70)}px`;
    };
    const leave = () => {
      vline.setAttribute('visibility', 'hidden');
      dot.setAttribute('visibility', 'hidden');
      tip.hidden = true;
    };
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerdown', move);
    svg.addEventListener('pointerleave', leave);
    box.replaceChildren(svg, tip);
  }

  // ---------- novinka každou hodinu ----------
  const hourNow = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));

  function renderHeadline() {
    const item = pickHourly(H.news);
    H.newsHour = hourNow();
    const link = $('#headline-link');
    if (!item) {
      $('#headline-text').textContent = 'Novinku se teď nepodařilo načíst. Mrkni na odkazy níže.';
      $('#headline-src').textContent = '';
      link.hidden = true;
      return;
    }
    $('#headline-text').textContent = item.text;
    $('#headline-src').textContent = `· Wikipedie${H.newsLang === 'en' ? ' (anglicky)' : ''}`;
    if (item.url) {
      link.href = item.url;
      link.hidden = false;
    } else link.hidden = true;
  }

  async function loadNews() {
    const { lang, items } = await fetchNews();
    H.newsAt = Date.now();
    H.news = items;
    H.newsLang = lang;
    renderHeadline();
  }

  // ---------- maily ----------
  async function loadMail() {
    const p = $('#mail-text');
    const num = $('#mail-num');
    const grant = $('#mail-grant');
    grant.hidden = true;
    if (!auth.granted(SCOPE_GMAIL)) {
      num.textContent = '–';
      $('#mail-imp').hidden = true;
      p.textContent = 'Pro počet nepřečtených mailů je potřeba jednou povolit přístup (jen počty, ne obsah).';
      grant.hidden = false;
      return;
    }
    try {
      const { unread, important } = await fetchRecentCounts({ request, n: MAIL_RECENT });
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
    const sig = (l) => l.map((t) => `${t.id}:${t.updatedAt}`).sort().join('|');
    const localNewer = sig(merged) !== sig(remote);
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

  function addTodo(text, due) {
    if (!text.trim()) return;
    H.todos = [...H.todos, { ...createTodo(text), due: due || null }];
    cacheTodos();
    renderTodos();
    scheduleTodoSave();
  }

  function renameTag(color, name) {
    H.todos = setTag(H.todos, color, name);
    cacheTodos();
    renderTodos();
    scheduleTodoSave();
  }

  function todoItem(t, tags, today) {
    const li = el('li', { class: `todo${t.done ? ' done' : ''}` });
    if (t.color) li.style.setProperty('--c', t.color);
    const check = el('input', { type: 'checkbox', 'aria-label': 'Splněno' });
    check.checked = t.done;
    check.addEventListener('change', () => updateTodo(t.id, { done: check.checked }));
    const text = el('span', { class: 'todo-text', title: 'Klikni pro úpravu textu' }, t.text);
    text.addEventListener('click', async () => {
      const v = await ask({ title: 'Upravit úkol', value: t.text, okText: 'Uložit' });
      if (v && v !== t.text) updateTodo(t.id, { text: v });
    });
    const meta = el('span', { class: 'todo-meta' });
    if (t.color && tags[t.color]) meta.append(el('span', { class: 'tag' }, tags[t.color]));
    const due = dueInfo(t.due, today);
    if (due && !t.done) meta.append(el('span', { class: `due ${due.level}` }, `${due.level === 'overdue' ? '⚠' : '📅'} ${due.label}`));
    else if (due) meta.append(el('span', { class: 'due later' }, `📅 ${due.label}`));
    const edit = el('button', { class: 'color-dot', type: 'button', 'aria-label': 'Barva, štítek a termín', title: 'Barva, štítek a termín' });
    edit.addEventListener('click', () => {
      H.openPalette = H.openPalette === t.id ? null : t.id;
      renderTodos();
    });
    const del = el('button', { class: 'del', type: 'button', 'aria-label': 'Smazat úkol' }, '✕');
    del.addEventListener('click', () => updateTodo(t.id, { deleted: true }));
    li.append(el('label', { class: 'todo-check' }, check), text, meta, edit, del);

    if (H.openPalette === t.id) {
      const panel = el('div', { class: 'todo-panel' });
      // barvy
      const pal = el('div', { class: 'palette' });
      for (const c of [null, ...TODO_COLORS]) {
        const b = el('button', {
          type: 'button',
          class: `swatch${(t.color || null) === c ? ' sel' : ''}${c ? '' : ' none'}`,
          'aria-label': c ? `Barva ${tags[c] || c}` : 'Bez barvy',
          title: c ? tags[c] || 'bez názvu' : 'Bez barvy',
        });
        if (c) b.style.background = c;
        b.addEventListener('click', () => updateTodo(t.id, { color: c }));
        pal.append(b);
      }
      panel.append(el('div', { class: 'panel-row' }, el('span', { class: 'panel-lbl' }, 'Barva'), pal));
      // jméno štítku pro vybranou barvu
      if (t.color) {
        const name = el('input', { class: 'panel-input', maxlength: '20', placeholder: 'např. škola', 'aria-label': 'Název štítku' });
        name.value = tags[t.color] || '';
        name.addEventListener('change', () => renameTag(t.color, name.value));
        panel.append(el('div', { class: 'panel-row' }, el('span', { class: 'panel-lbl' }, 'Štítek'), name, el('span', { class: 'muted tiny' }, 'platí pro všechny úkoly této barvy')));
      }
      // termín
      const date = el('input', { type: 'date', class: 'panel-input', 'aria-label': 'Termín' });
      date.value = t.due || '';
      date.addEventListener('change', () => updateTodo(t.id, { due: date.value || null }));
      const clear = el('button', { type: 'button', class: 'btn ghost small' }, 'Bez termínu');
      clear.addEventListener('click', () => updateTodo(t.id, { due: null }));
      const close = el('button', { type: 'button', class: 'btn small' }, 'Hotovo');
      close.addEventListener('click', () => {
        H.openPalette = null;
        renderTodos();
      });
      panel.append(el('div', { class: 'panel-row' }, el('span', { class: 'panel-lbl' }, 'Termín'), date, clear, close));
      li.append(panel);
    }
    return li;
  }

  const EMPTY = {
    all: 'Zatím žádné úkoly. Přidej první nahoře.',
    today: 'Na dnešek nic nehoří. 🎉',
    week: 'Tento týden nic s termínem.',
    done: 'Zatím nic hotového.',
  };

  function renderTodos() {
    const today = todayIso();
    const tags = getTags(H.todos);
    const { done, total } = progress(H.todos);
    $('#todo-bar').style.width = total ? `${Math.round((done / total) * 100)}%` : '0%';
    $('#todo-prog').textContent = total ? `${done}/${total} hotovo` : '';
    const open = total - done;
    $('#todo-count').textContent = open ? `zbývá ${open}` : total ? 'vše hotovo 🎉' : '';
    for (const b of document.querySelectorAll('#todo-filters .fchip')) {
      const f = b.dataset.f;
      b.classList.toggle('active', f === H.todoFilter);
      const n = f === 'all' ? 0 : filterTodos(H.todos, f, today).length;
      b.dataset.count = n ? String(n) : '';
    }

    const list = filterTodos(H.todos, H.todoFilter, today);
    const items = [];
    if (H.todoFilter === 'all') {
      const opens = list.filter((t) => !t.done);
      const dones = list.filter((t) => t.done);
      items.push(...opens.map((t) => todoItem(t, tags, today)));
      if (dones.length) {
        items.push(el('li', { class: 'todo-sep muted' }, `Hotovo (${dones.length})`));
        items.push(...dones.map((t) => todoItem(t, tags, today)));
      }
    } else items.push(...list.map((t) => todoItem(t, tags, today)));
    if (!list.length) items.push(el('li', { class: 'muted empty-todo' }, EMPTY[H.todoFilter] || EMPTY.all));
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
      addTodo($('#todo-input').value, $('#todo-due').value);
      $('#todo-input').value = '';
      $('#todo-due').value = '';
    });
    $('#mail-grant').addEventListener('click', () => auth.signIn());
    for (const b of document.querySelectorAll('#todo-filters .fchip')) {
      b.addEventListener('click', () => {
        H.todoFilter = b.dataset.f;
        localStorage.setItem('poznamky.todoFilter', H.todoFilter);
        renderTodos();
      });
    }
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
      setInterval(() => {
        tickClock();
        if (H.news.length && H.newsHour !== hourNow()) renderHeadline();
      }, 10000);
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
      if (force || Date.now() - H.newsAt > 60 * 60000) loadNews();
      else if (H.newsHour !== hourNow()) renderHeadline(); // nová hodina = nová zpráva
    },

    isTodoFile: (id) => id === H.todoFileId,

    async onTodoChange(change) {
      if (change.modifiedTime && change.modifiedTime === H.todoBase) return; // moje uložení
      await reloadTodos();
    },
  };
}

export { addDays };
