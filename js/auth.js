// Přihlášení Googlem přesměrováním (OAuth 2.0 pro webové aplikace v prohlížeči).
// Přesměrování místo vyskakovacího okna funguje i v aplikaci přidané na plochu iPhonu.

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_KEY = 'poznamky.token';
const STATE_KEY = 'poznamky.authState';

/** Adresa, kam se má Google vrátit = složka, ve které stránka leží. */
export function redirectUriFor(loc) {
  const dir = loc.pathname.replace(/[^/]*$/, '');
  return loc.origin + dir;
}

export function buildAuthUrl({ clientId, scopes, redirectUri, state }) {
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'token',
    scope: scopes,
    include_granted_scopes: 'true',
    state,
  });
  return `${AUTH_URL}?${p}`;
}

/**
 * Přečte odpověď Googlu z části adresy za #.
 * @returns {null | {token, expiresAt} | {error}}
 */
export function parseAuthResponse(hash, expectedState, now) {
  const p = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  if (!p.has('access_token') && !p.has('error')) return null;
  if (!expectedState || p.get('state') !== expectedState) return { error: 'state' };
  if (p.has('error')) return { error: p.get('error') };
  const expiresIn = Number(p.get('expires_in') || 3600);
  const out = { token: p.get('access_token'), expiresAt: now + expiresIn * 1000 };
  if (p.has('scope')) out.scope = p.get('scope');
  return out;
}

/** Má token všechna potřebná oprávnění? */
export function hasAllScopes(granted, required) {
  if (!granted) return false;
  const have = new Set(String(granted).split(/\s+/));
  return String(required).split(/\s+/).every((s) => have.has(s));
}

/** Část, která pracuje s prohlížečem (localStorage, location). */
// Stav přihlášení (state) je v localStorage, ne v sessionStorage: na iPhonu se po návratu
// od Googlu může otevřít jiná karta a sessionStorage by se ztratil.
export function initAuth({
  clientId,
  scopes,
  requiredScopes = scopes,
  storage = localStorage,
  session = localStorage,
  loc = location,
}) {
  let saved = null;
  try {
    saved = JSON.parse(storage.getItem(TOKEN_KEY) || 'null');
  } catch {
    saved = null;
  }

  // Vracíme se právě od Googlu?
  let lastError = null;
  const resp = parseAuthResponse(loc.hash, session.getItem(STATE_KEY), Date.now());
  if (resp) {
    session.removeItem(STATE_KEY);
    history.replaceState(null, '', loc.pathname + loc.search); // schová token z adresy
    if (resp.token) {
      saved = resp;
      storage.setItem(TOKEN_KEY, JSON.stringify(saved));
    } else {
      lastError = resp.error;
    }
  }

  return {
    lastError,
    /** Platný token, nebo null (30 s rezerva před vypršením). */
    getToken() {
      // starý token bez nových oprávnění (např. po přidání Gmailu) -> přihlásit znovu
      if (saved && saved.expiresAt - 30000 > Date.now() && hasAllScopes(saved.scope, requiredScopes)) return saved.token;
      return null;
    },
    expiresAt: () => saved?.expiresAt || 0,
    /** Povolil uživatel tohle oprávnění? (při přihlášení jde něco odškrtnout) */
    granted: (scope) => hasAllScopes(saved?.scope, scope),
    signIn() {
      const state = crypto.getRandomValues(new Uint32Array(4)).join('-');
      session.setItem(STATE_KEY, state);
      loc.assign(buildAuthUrl({ clientId, scopes, redirectUri: redirectUriFor(loc), state }));
    },
    signOut() {
      const token = saved?.token;
      saved = null;
      storage.removeItem(TOKEN_KEY);
      if (token) {
        // odvolá přístup u Googlu; výsledek nás nezajímá
        fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        }).catch(() => {});
      }
    },
  };
}
