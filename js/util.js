// Malé pomocné funkce bez závislosti na prohlížeči (dají se testovat v Node).
import { MAX_UPLOAD_BYTES, TIME_ZONE } from './config.js';

/** Zkontroluje soubor před nahráním. */
export function validateUpload(file) {
  if (!file || !file.size) return { ok: false, error: 'Soubor je prázdný.' };
  if (file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'Soubor je větší než 50 MB.' };
  }
  return { ok: true };
}

/** Upraví název složky / poznámky tak, aby byl bezpečný. */
export function sanitizeName(name) {
  const clean = String(name ?? '')
    .replace(/[\\/]/g, '-')
    .trim();
  return clean || 'Bez názvu';
}

/** Zjistí, na čem stránka běží. iPad se hlásí jako Mac, ale má dotyk. */
export function detectPlatform(userAgent, touchPoints = 0) {
  const ua = String(userAgent || '');
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
  if (/Macintosh/.test(ua) && touchPoints > 1) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Windows/.test(ua)) return 'windows';
  return 'other';
}

/** Aplikace Výplatní lístek existuje jen pro iOS, na Androidu tlačítko skryjeme. */
export function showPayslipApp(platform) {
  return platform !== 'android';
}

// --- formátování akcí z kalendáře ---

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const weekdayFmt = new Intl.DateTimeFormat('cs-CZ', { weekday: 'short', timeZone: 'UTC' });

function pragueParts(date) {
  const p = Object.fromEntries(partsFmt.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: p.minute };
}

function dayNumber(y, m, d) {
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

/** Převede akci z Google Kalendáře na { title, when } pro zobrazení. */
export function formatEvent(event, now = new Date()) {
  const title = event?.summary?.trim() || '(bez názvu)';
  const today = pragueParts(now);
  const todayN = dayNumber(today.y, today.m, today.d);

  let y, m, d, time;
  if (event?.start?.date) {
    [y, m, d] = event.start.date.split('-').map(Number);
    time = null;
  } else {
    const p = pragueParts(new Date(event?.start?.dateTime));
    ({ y, m, d } = p);
    time = `${p.h}:${p.min}`;
  }

  const diff = dayNumber(y, m, d) - todayN;
  let day;
  if (diff === 0) day = 'dnes';
  else if (diff === 1) day = 'zítra';
  else {
    const wd = weekdayFmt.format(new Date(Date.UTC(y, m - 1, d)));
    day = `${wd} ${d}. ${m}.`;
  }

  return { title, when: time ? `${day} ${time}` : `${day}, celý den` };
}
