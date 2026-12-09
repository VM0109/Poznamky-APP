// Předpověď počasí pro Prahu z Open-Meteo (zdarma, bez klíče).
// Jen se zobrazí na stránce, nikam se neukládá.

export const CITY = { name: 'Praha', latitude: 50.0755, longitude: 14.4378 };

export function buildWeatherUrl(city = CITY) {
  const p = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,precipitation_sum,wind_gusts_10m_max',
    timezone: 'Europe/Prague',
    forecast_days: '3',
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

export async function fetchWeather(fetchFn = (...a) => fetch(...a)) {
  const res = await fetchFn(buildWeatherUrl());
  if (!res.ok) throw new Error('Počasí se nepodařilo načíst');
  return (await res.json()).daily;
}

export function codeText(code) {
  if (code === 0) return 'jasno';
  if (code <= 2) return 'polojasno';
  if (code === 3) return 'zataženo';
  if (code === 45 || code === 48) return 'mlha';
  if (code >= 51 && code <= 55) return 'mrholení';
  if (code === 56 || code === 57 || code === 66 || code === 67) return 'mrznoucí déšť';
  if (code >= 61 && code <= 65) return 'déšť';
  if (code >= 71 && code <= 77) return 'sněžení';
  if (code >= 80 && code <= 82) return 'přeháňky';
  if (code === 85 || code === 86) return 'sněhové přeháňky';
  if (code >= 95) return 'bouřky';
  return 'proměnlivo';
}

const r = (x) => Math.round(Number(x) || 0);

export function weatherText(daily, city = CITY) {
  return `${city.name} dnes: ${codeText(daily.weather_code[0])}, ${r(daily.temperature_2m_min[0])} až ${r(
    daily.temperature_2m_max[0]
  )} °C`;
}

const DAY_LABEL = ['Dnes', 'Zítra', 'Pozítří'];

/** Varování podle předpovědi (neoficiální – oficiální výstrahy vydává ČHMÚ). */
export function weatherAlerts(daily) {
  const out = [];
  const days = Math.min(daily.time?.length || 0, DAY_LABEL.length);
  for (let i = 0; i < days; i++) {
    const snow = r(daily.snowfall_sum?.[i]);
    const gust = r(daily.wind_gusts_10m_max?.[i]);
    const tmin = r(daily.temperature_2m_min?.[i]);
    const rain = r(daily.precipitation_sum?.[i]);
    const code = daily.weather_code?.[i];
    const parts = [];
    const storm = snow >= 3 && gust >= 50;
    if (storm) parts.push(`sněhová bouře (${snow} cm sněhu, nárazy větru ${gust} km/h)`);
    else if (snow >= 10) parts.push(`vydatné sněžení (${snow} cm)`);
    else if (snow >= 3) parts.push(`sněžení (${snow} cm)`);
    if (!storm && gust >= 60) parts.push(`silný vítr (nárazy ${gust} km/h)`);
    if (tmin <= -10) parts.push(`silný mráz (až ${tmin} °C)`);
    if ([56, 57, 66, 67].includes(code)) parts.push('náledí (mrznoucí déšť)');
    if (code >= 95) parts.push('bouřky');
    if (rain >= 20 && snow < 3) parts.push(`vydatný déšť (${rain} mm)`);
    if (parts.length) out.push(`${DAY_LABEL[i]}: ${parts.join(', ')}`);
  }
  return out;
}
