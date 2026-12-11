// Novinka ze světa: rubrika „Aktuálně / In the news“ z Wikipedie (bez účtu).
// Jen se zobrazí, nic se neukládá. Každou hodinu se ukáže jiná zpráva.
import { TIME_ZONE } from './config.js';

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: 'numeric', hourCycle: 'h23' });

export function newsUrl(lang, date = new Date()) {
  const [y, m, d] = dayFmt.format(date).split('-');
  return `https://${lang}.wikipedia.org/api/rest_v1/feed/featured/${y}/${m}/${d}`;
}

const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>' };

/** Z HTML udělá obyčejný text (vkládá se jen jako text, nikdy jako HTML). */
export function stripHtml(html) {
  return String(html || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(nbsp|amp|quot|#39|lt|gt);/g, (e) => ENTITIES[e])
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseNews(json) {
  return (json?.news || [])
    .map((n) => {
      const page = n.links?.[0]?.content_urls?.desktop?.page;
      return { text: stripHtml(n.story), url: /^https:\/\//.test(page || '') ? page : null };
    })
    .filter((n) => n.text);
}

/** Vybere zprávu podle hodiny – v rámci hodiny stejná, další hodinu jiná. */
export function pickHourly(items, now = new Date()) {
  if (!items.length) return null;
  const [y, m, d] = dayFmt.format(now).split('-').map(Number);
  const hours = Math.round(Date.UTC(y, m - 1, d) / 3600000) + Number(hourFmt.format(now));
  return items[hours % items.length];
}

/** Zkusí češtinu, pak angličtinu; dnešek, případně včerejšek. */
export async function fetchNews(fetchFn = (...a) => fetch(...a), now = new Date()) {
  const yesterday = new Date(now.getTime() - 86400000);
  for (const lang of ['cs', 'en']) {
    for (const day of [now, yesterday]) {
      try {
        const res = await fetchFn(newsUrl(lang, day));
        if (!res.ok) continue;
        const items = parseNews(await res.json());
        if (items.length) return { lang, items };
      } catch {
        /* zkusit další */
      }
    }
  }
  return { lang: null, items: [] };
}
