// Uvítání na hlavní stránce. Všechno je přímo tady v kódu, nic se nestahuje.
import { TIME_ZONE } from './config.js';

export const HOME_AFTER_MS = 60 * 60 * 1000; // hlavní stránka po víc než hodině

export function shouldShowHome(lastActive, now = Date.now()) {
  return !lastActive || now - lastActive > HOME_AFTER_MS;
}

const hourFmt = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: TIME_ZONE });

export function greeting(now = new Date()) {
  const h = Number(hourFmt.format(now));
  if (h >= 5 && h < 10) return 'Dobré ráno';
  if (h >= 10 && h < 12) return 'Dobré dopoledne';
  if (h >= 12 && h < 18) return 'Dobré odpoledne';
  if (h >= 18 && h < 23) return 'Dobrý večer';
  return 'Dobrou noc';
}

const dateFmt = new Intl.DateTimeFormat('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TIME_ZONE });

export function dateText(now = new Date()) {
  return dateFmt.format(now);
}

const dayFmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: TIME_ZONE });

function dayIndex(now) {
  const [y, m, d] = dayFmt.format(now).split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

export function factOfDay(now = new Date()) {
  return FACTS[dayIndex(now) % FACTS.length];
}

export const NEWS_LINKS = [
  { title: 'ČT24 – zprávy', url: 'https://ct24.ceskatelevize.cz/' },
  { title: 'iROZHLAS', url: 'https://www.irozhlas.cz/' },
  { title: 'ČHMÚ – výstrahy a počasí', url: 'https://www.chmi.cz/' },
  { title: 'Reuters – svět', url: 'https://www.reuters.com/world/' },
  { title: 'Wikipedie – výročí dne', url: 'https://cs.wikipedia.org/wiki/Hlavn%C3%AD_strana' },
];

export const FACTS = [
  'Med se nekazí – v egyptských hrobkách se našel med starý tisíce let.',
  'Chobotnice mají tři srdce a modrou krev.',
  'Světlo ze Slunce letí k Zemi zhruba 8 minut a 20 sekund.',
  'První počítačový „bug“ byla skutečná můra, kterou v roce 1947 našli v počítači Harvard Mark II.',
  'Slovo „robot“ se poprvé objevilo ve hře R.U.R. od Karla Čapka (1920). Vymyslel ho jeho bratr Josef.',
  'Otto Wichterle vyrobil první měkké kontaktní čočky doma na přístroji ze stavebnice Merkur (1961).',
  'Banán je z pohledu botaniky bobule, jahoda ne.',
  'Den na Venuši (jedna otočka kolem osy) trvá déle než její rok.',
  'Tranzistor vznikl v Bellových laboratořích v roce 1947.',
  'Georg Simon Ohm publikoval svůj zákon U = R · I v roce 1827.',
  'Žraloci jsou na Zemi déle než stromy.',
  'Nejvyšší sopka Sluneční soustavy, Olympus Mons na Marsu, měří asi 22 km.',
  'Mozek spotřebuje zhruba pětinu energie celého těla.',
  'Základní kámen Karlova mostu byl položen v roce 1357.',
  'Pražský orloj z roku 1410 je nejstarší dosud fungující astronomický orloj na světě.',
  'Sněhové vločky mají skoro vždy šestičetnou souměrnost.',
  'Blesk je několikrát teplejší než povrch Slunce.',
  'Wi-Fi v pásmu 2,4 GHz používá stejné frekvence jako mikrovlnná trouba.',
  'První SMS na světě („Merry Christmas“) byla odeslána v roce 1992.',
  'Rozložení klávesnice QWERTY vzniklo pro psací stroje v 70. letech 19. století.',
  'Linus Torvalds ohlásil Linux v roce 1991 jako „jen koníček“.',
  'Navigační počítač Apolla 11 měl paměť RAM jen asi 4 kB.',
  'Elektrony v drátu se posouvají jen zlomky milimetru za sekundu, i když se proud „šíří“ skoro rychlostí světla.',
  'Vltava je nejdelší česká řeka – měří 430 km.',
  'Sněžka je s 1 603 metry nejvyšší horou Česka.',
  'Plejtvák obrovský je největší živočich, o kterém víme, že kdy žil.',
  'Diamant i grafit v tužce jsou ze stejného prvku – uhlíku.',
  'Zvuk se ve vodě šíří asi čtyřikrát rychleji než ve vzduchu.',
  'Rok na Merkuru trvá jen 88 pozemských dní.',
  'Jazyk Python je pojmenovaný po skupině Monty Python, ne po hadovi.',
  'První webová stránka na světě běžela v CERNu v roce 1991.',
  'Supravodiče vedou proud bez odporu, když se dostatečně vychladí.',
  'Kostra dospělého člověka má 206 kostí.',
  'Měsíc se od Země každý rok vzdálí asi o 3,8 cm.',
  'Mount Everest stále roste – o několik milimetrů ročně.',
  'Kondenzátor a cívka „ukládají“ energii: kondenzátor v elektrickém poli, cívka v magnetickém.',
];

/** „Týden 50 · 2026“ – číslo týdne podle ISO (pondělí je první den). */
export function weekText(now = new Date()) {
  const [y, m, d] = dayFmt.format(now).split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const wd = (date.getUTCDay() + 6) % 7; // pondělí = 0
  date.setUTCDate(date.getUTCDate() - wd + 3); // čtvrtek téhož týdne
  const weekYear = date.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(weekYear, 0, 4));
  const ftWd = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - ftWd + 3);
  const week = 1 + Math.round((date - firstThursday) / (7 * 86400000));
  return `Týden ${week} · ${weekYear}`;
}
