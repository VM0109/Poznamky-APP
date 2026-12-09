// Nastavení celé aplikace. Client ID není tajné, smí být v kódu.
// (Client secret se v prohlížeči nepoužívá a sem NIKDY nepatří.)
export const CLIENT_ID =
  '192291295218-4kjjll06mnf2amncd1l9dp55dd8a5mik.apps.googleusercontent.com';

export const SCOPES =
  'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/calendar.readonly';

export const ROOT_NAME = 'Poznámky (web)';
export const PAYSLIP_FOLDER = 'Výplatní pásky';

export const POLL_MS = 3000;
export const SAVE_DEBOUNCE_MS = 1000;
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export const CAL_MAX = 10;
export const CAL_DAYS = 14;
export const CAL_REFRESH_MS = 300000;

export const PAIRDROP_URL = 'https://pairdrop.net';
export const PAYSLIP_APP_URL =
  'https://apps.apple.com/cz/app/v%C3%BDplatn%C3%AD-l%C3%ADstek/id1122658747?l=cs';

export const TIME_ZONE = 'Europe/Prague';
