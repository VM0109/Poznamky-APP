// Počet nepřečtených mailů. Používá jen oprávnění ke štítkům (gmail.labels):
// stránka vidí čísla, ale nemůže číst obsah ani předměty mailů.

const API = 'https://gmail.googleapis.com/gmail/v1/users/me/labels';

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
