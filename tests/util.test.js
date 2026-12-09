import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateUpload,
  sanitizeName,
  detectPlatform,
  showPayslipApp,
  formatEvent,
} from '../js/util.js';

const MB = 1024 * 1024;

test('validateUpload: přesně 50 MB projde', () => {
  assert.deepEqual(validateUpload({ name: 'a.pdf', size: 50 * MB }), { ok: true });
});

test('validateUpload: víc než 50 MB neprojde', () => {
  const r = validateUpload({ name: 'a.pdf', size: 50 * MB + 1 });
  assert.equal(r.ok, false);
  assert.match(r.error, /50 MB/);
});

test('validateUpload: prázdný soubor neprojde', () => {
  assert.equal(validateUpload({ name: 'a.pdf', size: 0 }).ok, false);
});

test('sanitizeName: lomítko se nahradí pomlčkou', () => {
  assert.equal(sanitizeName('Elektro/zapojení'), 'Elektro-zapojení');
  assert.equal(sanitizeName('a\\b'), 'a-b');
});

test('sanitizeName: prázdný název', () => {
  assert.equal(sanitizeName('   '), 'Bez názvu');
});

test('sanitizeName: diakritika zůstane', () => {
  assert.equal(sanitizeName('  Účtenky '), 'Účtenky');
});

const UA = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  ipad:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  android:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  windows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
};

test('detectPlatform', () => {
  assert.equal(detectPlatform(UA.iphone), 'ios');
  assert.equal(detectPlatform(UA.ipad, 5), 'ios');
  assert.equal(detectPlatform(UA.ipad, 0), 'other'); // obyčejný Mac
  assert.equal(detectPlatform(UA.android), 'android');
  assert.equal(detectPlatform(UA.windows), 'windows');
});

test('showPayslipApp: na Androidu ne', () => {
  assert.equal(showPayslipApp('android'), false);
  assert.equal(showPayslipApp('ios'), true);
  assert.equal(showPayslipApp('windows'), true);
  assert.equal(showPayslipApp('other'), true);
});

const NOW = new Date('2026-12-09T12:00:00+01:00'); // středa

test('formatEvent: celodenní zítra', () => {
  assert.deepEqual(formatEvent({ summary: 'Maturita', start: { date: '2026-12-10' } }, NOW), {
    title: 'Maturita',
    when: 'zítra, celý den',
  });
});

test('formatEvent: dnes s časem', () => {
  const r = formatEvent({ summary: 'Brigáda', start: { dateTime: '2026-12-09T15:30:00+01:00' } }, NOW);
  assert.equal(r.when, 'dnes 15:30');
});

test('formatEvent: jiný den', () => {
  const r = formatEvent({ summary: 'X', start: { dateTime: '2026-12-14T09:00:00+01:00' } }, NOW);
  assert.equal(r.when, 'po 14. 12. 9:00');
});

test('formatEvent: jiný den celodenní', () => {
  const r = formatEvent({ summary: 'X', start: { date: '2026-12-14' } }, NOW);
  assert.equal(r.when, 'po 14. 12., celý den');
});

test('formatEvent: bez názvu', () => {
  const r = formatEvent({ start: { date: '2026-12-09' } }, NOW);
  assert.deepEqual(r, { title: '(bez názvu)', when: 'dnes, celý den' });
});

test('formatEvent: čas po půlnoci UTC se počítá v pražském čase', () => {
  // 23:30 UTC 9. 12. = 00:30 10. 12. v Praze -> zítra
  const r = formatEvent({ summary: 'X', start: { dateTime: '2026-12-09T23:30:00Z' } }, NOW);
  assert.equal(r.when, 'zítra 0:30');
});
