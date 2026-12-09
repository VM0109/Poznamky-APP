import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequest, AuthError, NetworkError } from '../js/api.js';
import { createDrive } from '../js/drive.js';
import { fetchUpcoming } from '../js/calendar.js';

function res(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

/** Falešný fetch: odpovídá podle seznamu handlerů, zaznamenává volání. */
function fakeFetch(handlers) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    const h = handlers.shift();
    if (!h) throw new Error('nečekané volání ' + url);
    return h(String(url), opts);
  };
  fn.calls = calls;
  return fn;
}

function setup(handlers, extra = {}) {
  const fetchFn = fakeFetch(handlers);
  let authErrors = 0;
  const request = createRequest({
    fetchFn,
    getToken: () => 'TOKEN',
    onAuthError: () => authErrors++,
    sleep: async () => {},
    ...extra,
  });
  return { fetchFn, request, drive: createDrive({ request }), authErrors: () => authErrors };
}

test('request posílá Bearer token', async () => {
  const { fetchFn, request } = setup([() => res(200, { a: 1 })]);
  assert.deepEqual(await request('https://x/y'), { a: 1 });
  assert.equal(fetchFn.calls[0].opts.headers.Authorization, 'Bearer TOKEN');
});

test('save queue survives 401: onAuthError jednou a AuthError', async () => {
  const { drive, authErrors } = setup([() => res(401, {})]);
  await assert.rejects(drive.saveText('n1', 'ahoj'), AuthError);
  assert.equal(authErrors(), 1);
});

test('bez tokenu: AuthError bez volání sítě', async () => {
  const fetchFn = fakeFetch([]);
  let n = 0;
  const request = createRequest({ fetchFn, getToken: () => null, onAuthError: () => n++ });
  await assert.rejects(request('https://x'), AuthError);
  assert.equal(fetchFn.calls.length, 0);
  assert.equal(n, 1);
});

test('retries on network error: 2× TypeError, potřetí OK', async () => {
  const boom = () => {
    throw new TypeError('Failed to fetch');
  };
  const slept = [];
  const fetchFn = fakeFetch([boom, boom, () => res(200, { ok: 1 })]);
  const request = createRequest({
    fetchFn,
    getToken: () => 'T',
    onAuthError: () => {},
    sleep: async (ms) => slept.push(ms),
  });
  assert.deepEqual(await request('https://x'), { ok: 1 });
  assert.equal(fetchFn.calls.length, 3);
  assert.deepEqual(slept, [2000, 2000]);
});

test('3× síťová chyba -> NetworkError', async () => {
  const boom = () => {
    throw new TypeError('Failed to fetch');
  };
  const { request } = setup([boom, boom, boom]);
  await assert.rejects(request('https://x'), NetworkError);
});

test('ensureFolder najde existující složku', async () => {
  const { drive, fetchFn } = setup([() => res(200, { files: [{ id: 'F1', name: 'Poznámky (web)' }] })]);
  assert.equal(await drive.ensureFolder('Poznámky (web)', null), 'F1');
  const q = new URL(fetchFn.calls[0].url).searchParams.get('q');
  assert.match(q, /name='Poznámky \(web\)'/);
  assert.match(q, /mimeType='application\/vnd.google-apps.folder'/);
  assert.match(q, /trashed=false/);
  assert.match(q, /'root' in parents/);
});

test('ensureFolder vytvoří složku, když chybí', async () => {
  const { drive, fetchFn } = setup([
    () => res(200, { files: [] }),
    () => res(200, { id: 'NEW' }),
  ]);
  assert.equal(await drive.ensureFolder('Výplatní pásky', 'ROOT'), 'NEW');
  const c = fetchFn.calls[1];
  assert.equal(c.opts.method, 'POST');
  assert.deepEqual(JSON.parse(c.opts.body), {
    name: 'Výplatní pásky',
    mimeType: 'application/vnd.google-apps.folder',
    parents: ['ROOT'],
  });
});

test('ensureFolder: apostrof v názvu je escapovaný', async () => {
  const { drive, fetchFn } = setup([() => res(200, { files: [{ id: 'X' }] })]);
  await drive.ensureFolder("Tom's", 'P');
  const q = new URL(fetchFn.calls[0].url).searchParams.get('q');
  assert.match(q, /name='Tom\\'s'/);
});

test('saveText: PATCH na upload endpoint, vrací modifiedTime', async () => {
  const { drive, fetchFn } = setup([() => res(200, { modifiedTime: '2026-12-09T12:00:00.000Z' })]);
  const r = await drive.saveText('n1', 'ahoj');
  assert.deepEqual(r, { modifiedTime: '2026-12-09T12:00:00.000Z' });
  const c = fetchFn.calls[0];
  assert.equal(c.opts.method, 'PATCH');
  assert.match(c.url, /upload\/drive\/v3\/files\/n1\?uploadType=media/);
  assert.match(c.url, /fields=modifiedTime/);
  assert.equal(c.opts.body, 'ahoj');
});

test('readText vrátí text i modifiedTime', async () => {
  const { drive } = setup([
    (url) => (url.includes('alt=media') ? res(200, 'obsah') : res(200, { modifiedTime: 'T1' })),
    (url) => (url.includes('alt=media') ? res(200, 'obsah') : res(200, { modifiedTime: 'T1' })),
  ]);
  assert.deepEqual(await drive.readText('n1'), { text: 'obsah', modifiedTime: 'T1' });
});

test('createNote přidá .txt a pošle multipart', async () => {
  const { drive, fetchFn } = setup([() => res(200, { id: 'N', name: 'Nákup.txt' })]);
  const f = await drive.createNote('Nákup', 'F', '');
  assert.equal(f.id, 'N');
  const c = fetchFn.calls[0];
  assert.match(c.url, /uploadType=multipart/);
  const body = await c.opts.body.text();
  assert.match(body, /"name":"Nákup.txt"/);
  assert.match(body, /"parents":\["F"\]/);
});

test('listChildren projde všechny stránky', async () => {
  const { drive } = setup([
    () => res(200, { files: [{ id: 'a' }], nextPageToken: 'p2' }),
    () => res(200, { files: [{ id: 'b' }] }),
  ]);
  const files = await drive.listChildren('F');
  assert.deepEqual(files.map((f) => f.id), ['a', 'b']);
});

test('listChanges spojí stránky a vrátí newStartPageToken', async () => {
  const { drive, fetchFn } = setup([
    () =>
      res(200, {
        changes: [{ fileId: 'a', removed: false, file: { id: 'a', modifiedTime: 'T', trashed: false } }],
        nextPageToken: 'p2',
      }),
    () =>
      res(200, {
        changes: [{ fileId: 'b', removed: false, file: { id: 'b', trashed: true } }],
        newStartPageToken: 'NEXT',
      }),
  ]);
  const r = await drive.listChanges('START');
  assert.equal(r.newStartPageToken, 'NEXT');
  assert.equal(r.changes.length, 2);
  assert.equal(r.changes[0].modifiedTime, 'T');
  assert.equal(r.changes[1].removed, true); // v koši = smazané
  assert.match(fetchFn.calls[0].url, /pageToken=START/);
  assert.match(fetchFn.calls[1].url, /pageToken=p2/);
});

test('fetchUpcoming: timeMax = now + 14 dní, max 10 akcí', async () => {
  const { request, fetchFn } = setup([() => res(200, { items: [{ summary: 'A' }] })]);
  const now = new Date('2026-12-09T12:00:00.000Z');
  const items = await fetchUpcoming({ request, now });
  assert.deepEqual(items, [{ summary: 'A' }]);
  const u = new URL(fetchFn.calls[0].url);
  assert.equal(u.pathname, '/calendar/v3/calendars/primary/events');
  assert.equal(u.searchParams.get('timeMin'), '2026-12-09T12:00:00.000Z');
  assert.equal(u.searchParams.get('timeMax'), '2026-12-23T12:00:00.000Z');
  assert.equal(u.searchParams.get('maxResults'), '10');
  assert.equal(u.searchParams.get('singleEvents'), 'true');
  assert.equal(u.searchParams.get('orderBy'), 'startTime');
});

test('getMeta: 404 -> null', async () => {
  const { drive } = setup([() => res(404, { error: { message: 'File not found' } })]);
  assert.equal(await drive.getMeta('x'), null);
});

test('getMeta: vrátí trashed a modifiedTime', async () => {
  const { drive, fetchFn } = setup([() => res(200, { id: 'x', modifiedTime: 'T', trashed: false })]);
  const m = await drive.getMeta('x');
  assert.equal(m.modifiedTime, 'T');
  assert.match(fetchFn.calls[0].url, /fields=.*trashed/);
});

test('chyba API nese status', async () => {
  const { request } = setup([() => res(403, { error: { message: 'insufficient' } })]);
  await assert.rejects(request('https://x'), (e) => e.status === 403 && /insufficient/.test(e.message));
});

test('createFile: JSON soubor multipartem', async () => {
  const { drive, fetchFn } = setup([() => res(200, { id: 'J' })]);
  await drive.createFile('Úkoly.json', 'ROOT', '[]', 'application/json');
  const body = await fetchFn.calls[0].opts.body.text();
  assert.match(body, /"name":"Úkoly.json"/);
  assert.match(body, /"mimeType":"application\/json"/);
});
