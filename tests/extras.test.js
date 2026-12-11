import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchRecentCounts } from '../js/gmail.js';
import { buildChartUrl, parseChart, chartGeometry, periodChange } from '../js/chart.js';
import { newsUrl, parseNews, pickHourly, stripHtml } from '../js/news.js';

// ---------- maily z posledních N ----------
test('fetchRecentCounts: nepřečtené jen mezi posledními 50', async () => {
  const urls = [];
  const ids = (...a) => ({ messages: a.map((id) => ({ id })) });
  const request = async (url) => {
    urls.push(url);
    const u = new URL(url);
    const labels = u.searchParams.getAll('labelIds').sort().join(',');
    if (labels === 'INBOX') return ids('m1', 'm2', 'm3', 'm4');
    if (labels === 'INBOX,UNREAD') return ids('m2', 'm4', 'old9');
    if (labels === 'IMPORTANT,INBOX,UNREAD') return ids('m4', 'old9');
    throw new Error('neznámý dotaz ' + url);
  };
  assert.deepEqual(await fetchRecentCounts({ request, n: 50 }), { unread: 2, important: 1, total: 4 });
  for (const url of urls) {
    const u = new URL(url);
    assert.equal(u.origin + u.pathname, 'https://gmail.googleapis.com/gmail/v1/users/me/messages');
    assert.equal(u.searchParams.get('maxResults'), '50');
    assert.equal(u.searchParams.get('q'), null); // gmail.metadata nepovoluje q
  }
});

test('fetchRecentCounts: prázdná schránka', async () => {
  const request = async () => ({});
  assert.deepEqual(await fetchRecentCounts({ request, n: 50 }), { unread: 0, important: 0, total: 0 });
});

// ---------- graf ----------
test('buildChartUrl: 90 dní, denní body, USD', () => {
  const u = new URL(buildChartUrl('bitcoin'));
  assert.equal(u.origin + u.pathname, 'https://api.coingecko.com/api/v3/coins/bitcoin/market_chart');
  assert.equal(u.searchParams.get('vs_currency'), 'usd');
  assert.equal(u.searchParams.get('days'), '90');
  assert.equal(u.searchParams.get('interval'), 'daily');
});

test('parseChart + periodChange', () => {
  const pts = parseChart({ prices: [[1000, 100], [2000, 120], [3000, 90]] });
  assert.deepEqual(pts, [{ t: 1000, p: 100 }, { t: 2000, p: 120 }, { t: 3000, p: 90 }]);
  assert.equal(periodChange(pts), -10);
  assert.deepEqual(parseChart({}), []);
});

test('chartGeometry: body v rámečku, min dole, max nahoře', () => {
  const pts = [{ t: 0, p: 10 }, { t: 1, p: 30 }, { t: 2, p: 20 }];
  const g = chartGeometry(pts, 300, 100, 10);
  assert.equal(g.min, 10);
  assert.equal(g.max, 30);
  assert.deepEqual(g.xy[0], [10, 90]);
  assert.deepEqual(g.xy[1], [150, 10]);
  assert.deepEqual(g.xy[2], [290, 50]);
  assert.match(g.line, /^M10 90 L150 10 L290 50$/);
  assert.match(g.area, /Z$/);
});

test('chartGeometry: rovná čára (min = max) nespadne', () => {
  const g = chartGeometry([{ t: 0, p: 5 }, { t: 1, p: 5 }], 100, 50, 0);
  assert.ok(g.xy.every(([, y]) => Number.isFinite(y)));
});

// ---------- novinka ----------
test('newsUrl: Wikipedie, datum s nulami', () => {
  assert.equal(newsUrl('cs', new Date('2026-03-05T10:00:00+01:00')), 'https://cs.wikipedia.org/api/rest_v1/feed/featured/2026/03/05');
});

test('stripHtml odstraní značky i komentáře', () => {
  assert.equal(stripHtml('<!--Jan 5--> A <a href="x">big</a> event&nbsp;happened.'), 'A big event happened.');
});

test('parseNews: text + odkaz na první článek', () => {
  const items = parseNews({
    news: [
      {
        story: '<!--Dec 10--> <b>Something</b> happened in <a href="./X">Prague</a>.',
        links: [{ titles: { normalized: 'Prague' }, content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Prague' } } }],
      },
      { story: 'Bez odkazu.' },
    ],
  });
  assert.deepEqual(items, [
    { text: 'Something happened in Prague.', url: 'https://en.wikipedia.org/wiki/Prague' },
    { text: 'Bez odkazu.', url: null },
  ]);
  assert.deepEqual(parseNews({}), []);
});

test('parseNews: odkaz jen https', () => {
  const items = parseNews({ news: [{ story: 'X', links: [{ content_urls: { desktop: { page: 'javascript:alert(1)' } } }] }] });
  assert.equal(items[0].url, null);
});

test('pickHourly: každou hodinu jiná, ve stejné hodině stejná', () => {
  const items = ['a', 'b', 'c'];
  const h10 = new Date('2026-12-11T10:05:00+01:00');
  const h10b = new Date('2026-12-11T10:55:00+01:00');
  const h11 = new Date('2026-12-11T11:01:00+01:00');
  assert.equal(pickHourly(items, h10), pickHourly(items, h10b));
  assert.notEqual(pickHourly(items, h10), pickHourly(items, h11));
  assert.equal(pickHourly([], h10), null);
});
