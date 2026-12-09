// Nadcházející akce z hlavního Google Kalendáře (jen čtení).
import { CAL_DAYS, CAL_MAX } from './config.js';

const API = 'https://www.googleapis.com/calendar/v3';

export async function fetchUpcoming({ request, now = new Date() }) {
  const timeMax = new Date(now.getTime() + CAL_DAYS * 86400000);
  const params = new URLSearchParams({
    timeMin: now.toISOString(),
    timeMax: timeMax.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: String(CAL_MAX),
  });
  const r = await request(`${API}/calendars/primary/events?${params}`);
  return r.items || [];
}
