import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCryptoUrl, parseCrypto, formatUsd, formatChange, changeClass, MARKET_LINKS } from '../js/markets.js';

test('buildCryptoUrl: CoinGecko, BTC/ETH/SOL v USD se změnou za 24 h', () => {
  const u = new URL(buildCryptoUrl());
  assert.equal(u.origin + u.pathname, 'https://api.coingecko.com/api/v3/simple/price');
  assert.equal(u.searchParams.get('ids'), 'bitcoin,ethereum,solana');
  assert.equal(u.searchParams.get('vs_currencies'), 'usd');
  assert.equal(u.searchParams.get('include_24hr_change'), 'true');
});

test('parseCrypto: pořadí podle seznamu, chybějící vynechá', () => {
  const r = parseCrypto({
    ethereum: { usd: 3500.5, usd_24h_change: -1.234 },
    bitcoin: { usd: 97123.4, usd_24h_change: 2.5 },
  });
  assert.deepEqual(r, [
    { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', usd: 97123.4, change: 2.5 },
    { id: 'ethereum', symbol: 'ETH', name: 'Ethereum', usd: 3500.5, change: -1.234 },
  ]);
});

test('formatUsd: velké bez desetin, malé s desetinami', () => {
  assert.equal(formatUsd(97123.4), '$97,123');
  assert.equal(formatUsd(3.456), '$3.46');
});

test('formatChange + changeClass', () => {
  assert.equal(formatChange(2.5), '+2,5 %');
  assert.equal(formatChange(-1.234), '−1,2 %');
  assert.equal(changeClass(2.5), 'up');
  assert.equal(changeClass(-0.4), 'down');
  assert.equal(changeClass(0.02), 'flat');
});

test('MARKET_LINKS: akcie i krypto, jen https', () => {
  assert.ok(MARKET_LINKS.stocks.length >= 2 && MARKET_LINKS.crypto.length >= 2);
  for (const l of [...MARKET_LINKS.stocks, ...MARKET_LINKS.crypto]) assert.match(l.url, /^https:\/\//);
});
