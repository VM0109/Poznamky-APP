import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAuthUrl, parseAuthResponse, redirectUriFor } from '../js/auth.js';

test('redirectUriFor: složka stránky bez index.html a bez #', () => {
  assert.equal(
    redirectUriFor({ origin: 'https://vm0109.github.io', pathname: '/Poznamky-APP/index.html' }),
    'https://vm0109.github.io/Poznamky-APP/'
  );
  assert.equal(
    redirectUriFor({ origin: 'https://vm0109.github.io', pathname: '/Poznamky-APP/' }),
    'https://vm0109.github.io/Poznamky-APP/'
  );
  assert.equal(redirectUriFor({ origin: 'http://localhost:3000', pathname: '/' }), 'http://localhost:3000/');
});

test('buildAuthUrl obsahuje vše potřebné', () => {
  const u = new URL(
    buildAuthUrl({ clientId: 'CID', scopes: 'a b', redirectUri: 'https://x/y/', state: 'S1' })
  );
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(u.searchParams.get('client_id'), 'CID');
  assert.equal(u.searchParams.get('response_type'), 'token');
  assert.equal(u.searchParams.get('scope'), 'a b');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://x/y/');
  assert.equal(u.searchParams.get('state'), 'S1');
  assert.equal(u.searchParams.get('include_granted_scopes'), 'true');
});

test('parseAuthResponse: platný token', () => {
  const r = parseAuthResponse('#state=S1&access_token=TOK&token_type=Bearer&expires_in=3599', 'S1', 1000);
  assert.deepEqual(r, { token: 'TOK', expiresAt: 1000 + 3599 * 1000 });
});

test('parseAuthResponse: špatný state se odmítne', () => {
  const r = parseAuthResponse('#state=JINY&access_token=TOK&expires_in=3599', 'S1', 0);
  assert.equal(r.error, 'state');
});

test('parseAuthResponse: chyba od Googlu', () => {
  const r = parseAuthResponse('#state=S1&error=access_denied', 'S1', 0);
  assert.equal(r.error, 'access_denied');
});

test('parseAuthResponse: žádná odpověď v adrese -> null', () => {
  assert.equal(parseAuthResponse('', 'S1', 0), null);
  assert.equal(parseAuthResponse('#neco', 'S1', 0), null);
});

test('parseAuthResponse: uloží i udělená oprávnění', () => {
  const r = parseAuthResponse('#state=S1&access_token=T&expires_in=10&scope=a%20b', 'S1', 0);
  assert.equal(r.scope, 'a b');
});
