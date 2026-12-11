// Počet nepřečtených mailů mezi posledními N v doručené poště.
// Oprávnění gmail.metadata: stránka nemůže číst obsah mailů. Stahuje jen ID zpráv
// (fields=messages(id)), takže ani předměty a odesílatele si nevyžádá.

const API = 'https://gmail.googleapis.com/gmail/v1/users/me/labels';
const MSG = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';

async function listIds(request, labels, n) {
  const p = new URLSearchParams({ maxResults: String(n), fields: 'messages(id)' });
  for (const l of labels) p.append('labelIds', l);
  const r = await request(`${MSG}?${p}`);
  return new Set((r?.messages || []).map((m) => m.id));
}

/** { unread, important, total } jen mezi posledními n maily v doručené poště. */
export async function fetchRecentCounts({ request, n = 50 }) {
  const recent = await listIds(request, ['INBOX'], n);
  const unread = await listIds(request, ['INBOX', 'UNREAD'], n);
  const important = await listIds(request, ['INBOX', 'UNREAD', 'IMPORTANT'], n);
  const count = (set) => [...set].filter((id) => recent.has(id)).length;
  return { unread: count(unread), important: count(important), total: recent.size };
}

export async function fetchMailCounts({ request }) {
  const inbox = await request(`${API}/INBOX`);
  const important = await request(`${API}/IMPORTANT`);
  return { unread: inbox.messagesUnread || 0, important: important.messagesUnread || 0 };
}

export function mailText(unread, important) {
  const n = Math.max(0, unread | 0);
  if (n === 0) return 'Nemáte žádné nové nepřečtené maily.';
  // důležité mohou být i mimo doručenou poštu, proto max. tolik, kolik je nepřečtených
  const imp = Math.min(Math.max(0, important | 0), n);

  let first;
  if (n === 1) first = 'Máte 1 nový nepřečtený mail';
  else if (n <= 4) first = `Máte ${n} nové nepřečtené maily`;
  else first = `Máte ${n} nových nepřečtených mailů`;

  let second;
  if (n === 1) second = imp ? 'je důležitý' : 'není důležitý';
  else if (imp === 0) second = 'žádný není důležitý';
  else if (imp === 1) second = 'důležitý je 1';
  else if (imp <= 4) second = `důležité jsou ${imp}`;
  else second = `důležitých je ${imp}`;

  return `${first}, ${second}.`;
}
