// Graf ceny kryptoměny za poslední 3 měsíce (CoinGecko, bez účtu). Jen se zobrazí.

export const CHART_DAYS = 90;

export function buildChartUrl(coinId) {
  const p = new URLSearchParams({ vs_currency: 'usd', days: String(CHART_DAYS), interval: 'daily' });
  return `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(coinId)}/market_chart?${p}`;
}

export function parseChart(json) {
  return (json?.prices || [])
    .filter((x) => Array.isArray(x) && Number.isFinite(x[0]) && Number.isFinite(x[1]))
    .map(([t, p]) => ({ t, p }));
}

export async function fetchChart(coinId, fetchFn = (...a) => fetch(...a)) {
  const res = await fetchFn(buildChartUrl(coinId));
  if (!res.ok) throw new Error('Graf se nepodařilo načíst');
  return parseChart(await res.json());
}

/** Změna v % od prvního k poslednímu bodu. */
export function periodChange(points) {
  if (points.length < 2 || !points[0].p) return 0;
  return ((points[points.length - 1].p - points[0].p) / points[0].p) * 100;
}

const r1 = (v) => Math.round(v * 10) / 10;

/** Souřadnice pro SVG: čára, plocha pod ní, min/max. */
export function chartGeometry(points, width, height, pad) {
  const ps = points.map((x) => x.p);
  const min = Math.min(...ps);
  const max = Math.max(...ps);
  const span = max - min || 1;
  const n = points.length;
  const xy = points.map((x, i) => [
    r1(pad + (n === 1 ? 0 : (i / (n - 1)) * (width - 2 * pad))),
    r1(max === min ? height / 2 : pad + ((max - x.p) / span) * (height - 2 * pad)),
  ]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
  const bottom = height - pad;
  const area = xy.length ? `${line} L${xy[xy.length - 1][0]} ${bottom} L${xy[0][0]} ${bottom} Z` : '';
  return { min, max, xy, line, area };
}
