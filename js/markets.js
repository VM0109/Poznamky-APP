// Trhy: odkazy na dění v akciích a kryptu + malý živý přehled kryptoměn (CoinGecko, bez účtu).
// Ceny se jen zobrazí, nikam se neukládají.

export const COINS = [
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
  { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
  { id: 'solana', symbol: 'SOL', name: 'Solana' },
];

export const MARKET_LINKS = {
  stocks: [
    { title: 'Patria – akcie a zprávy', url: 'https://www.patria.cz/' },
    { title: 'Yahoo Finance', url: 'https://finance.yahoo.com/' },
    { title: 'TradingView – trhy', url: 'https://www.tradingview.com/markets/' },
  ],
  crypto: [
    { title: 'CoinGecko', url: 'https://www.coingecko.com/' },
    { title: 'CoinMarketCap', url: 'https://coinmarketcap.com/' },
  ],
};

export function buildCryptoUrl() {
  const p = new URLSearchParams({
    ids: COINS.map((c) => c.id).join(','),
    vs_currencies: 'usd',
    include_24hr_change: 'true',
  });
  return `https://api.coingecko.com/api/v3/simple/price?${p}`;
}

export function parseCrypto(json) {
  return COINS.filter((c) => json?.[c.id]?.usd != null).map((c) => ({
    id: c.id,
    symbol: c.symbol,
    name: c.name,
    usd: json[c.id].usd,
    change: json[c.id].usd_24h_change,
  }));
}

export async function fetchCrypto(fetchFn = (...a) => fetch(...a)) {
  const res = await fetchFn(buildCryptoUrl());
  if (!res.ok) throw new Error('Ceny se nepodařilo načíst');
  return parseCrypto(await res.json());
}

export function formatUsd(v) {
  const digits = v < 10 ? 2 : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(v);
}

const pctFmt = new Intl.NumberFormat('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function formatChange(pct) {
  const n = Number(pct) || 0;
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  return `${sign}${pctFmt.format(Math.abs(n))} %`;
}

export function changeClass(pct) {
  const n = Number(pct) || 0;
  if (n >= 0.05) return 'up';
  if (n <= -0.05) return 'down';
  return 'flat';
}
