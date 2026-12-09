// Společné volání Google API: přidá token, opakuje při výpadku sítě, hlídá přihlášení.

export class AuthError extends Error {
  constructor() {
    super('Přihlášení vypršelo.');
    this.name = 'AuthError';
  }
}

export class NetworkError extends Error {
  constructor() {
    super('Nejde se připojit k internetu.');
    this.name = 'NetworkError';
  }
}

const RETRIES = 3;
const RETRY_WAIT_MS = 2000;

/**
 * Vrátí funkci request(url, options?, { as: 'json'|'text' }).
 * 401 nebo chybějící token -> onAuthError() + AuthError.
 * Síťová chyba -> 3 pokusy po 2 s, pak NetworkError.
 */
export function createRequest({
  fetchFn = (...a) => fetch(...a),
  getToken,
  onAuthError,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  return async function request(url, options = {}, { as = 'json' } = {}) {
    const token = getToken();
    if (!token) {
      onAuthError();
      throw new AuthError();
    }
    const opts = {
      ...options,
      headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` },
    };

    let res;
    for (let attempt = 1; ; attempt++) {
      try {
        res = await fetchFn(url, opts);
        break;
      } catch (err) {
        if (!(err instanceof TypeError)) throw err;
        if (attempt >= RETRIES) throw new NetworkError();
        await sleep(RETRY_WAIT_MS);
      }
    }

    if (res.status === 401) {
      onAuthError();
      throw new AuthError();
    }
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.json())?.error?.message || '';
      } catch {
        /* nic */
      }
      const err = new Error(`Google API chyba ${res.status}${detail ? ': ' + detail : ''}`);
      err.status = res.status;
      throw err;
    }
    if (res.status === 204) return null;
    return as === 'text' ? res.text() : res.json();
  };
}
