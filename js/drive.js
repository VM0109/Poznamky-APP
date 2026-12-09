// Práce s Google Drivem (REST API v3). Stránka vidí jen soubory, které sama vytvořila (drive.file).
import { sanitizeName } from './util.js';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const NOTE_MIME = 'text/plain';
const FIELDS = 'id,name,mimeType,modifiedTime,size,webViewLink,parents';

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

function qs(params) {
  return new URLSearchParams(params).toString();
}

/** Sestaví tělo multipart požadavku (metadata + obsah). */
function multipart(metadata, content, contentType) {
  const boundary = 'poznamky' + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
    content,
    `\r\n--${boundary}--`,
  ]);
  return { body, headers: { 'Content-Type': `multipart/related; boundary=${boundary}` } };
}

export function isNote(file) {
  return file.mimeType === NOTE_MIME && /\.txt$/i.test(file.name);
}

export function createDrive({ request }) {
  async function listAll(params) {
    const out = [];
    let pageToken;
    do {
      const r = await request(`${API}/files?${qs({ ...params, ...(pageToken ? { pageToken } : {}) })}`);
      out.push(...(r.files || []));
      pageToken = r.nextPageToken;
    } while (pageToken);
    return out;
  }

  async function createFolder(name, parentId) {
    const r = await request(`${API}/files?${qs({ fields: FIELDS })}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: sanitizeName(name), mimeType: FOLDER_MIME, parents: [parentId || 'root'] }),
    });
    return r;
  }

  return {
    /** Najde složku podle jména, nebo ji vytvoří. Vrací id. */
    async ensureFolder(name, parentId) {
      const q = [
        `name='${esc(name)}'`,
        `mimeType='${FOLDER_MIME}'`,
        'trashed=false',
        `'${esc(parentId || 'root')}' in parents`,
      ].join(' and ');
      const r = await request(`${API}/files?${qs({ q, fields: 'files(id,name)', spaces: 'drive' })}`);
      if (r.files && r.files.length) return r.files[0].id;
      const created = await request(`${API}/files?${qs({ fields: 'id' })}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId || 'root'] }),
      });
      return created.id;
    },

    createFolder,

    /** Obsah složky, nejnověji upravené první. */
    listChildren(folderId) {
      return listAll({
        q: `'${esc(folderId)}' in parents and trashed=false`,
        fields: `nextPageToken,files(${FIELDS})`,
        orderBy: 'modifiedTime desc',
        pageSize: '1000',
        spaces: 'drive',
      });
    },

    /** Obecný soubor s textovým obsahem (např. Úkoly.json). */
    createFile(name, folderId, content, mimeType) {
      const m = multipart({ name, mimeType, parents: [folderId] }, content, `${mimeType}; charset=UTF-8`);
      return request(`${UPLOAD}/files?${qs({ uploadType: 'multipart', fields: FIELDS })}`, {
        method: 'POST',
        headers: m.headers,
        body: m.body,
      });
    },

    async createNote(name, folderId, text = '') {
      let n = sanitizeName(name);
      if (!/\.txt$/i.test(n)) n += '.txt';
      const m = multipart({ name: n, mimeType: NOTE_MIME, parents: [folderId] }, text, 'text/plain; charset=UTF-8');
      return request(`${UPLOAD}/files?${qs({ uploadType: 'multipart', fields: FIELDS })}`, {
        method: 'POST',
        headers: m.headers,
        body: m.body,
      });
    },

    /** Metadata souboru, nebo null když neexistuje. */
    async getMeta(fileId) {
      try {
        return await request(
          `${API}/files/${encodeURIComponent(fileId)}?${qs({ fields: `${FIELDS},trashed` })}`
        );
      } catch (err) {
        if (err.status === 404) return null;
        throw err;
      }
    },

    async readText(fileId) {
      const [text, meta] = await Promise.all([
        request(`${API}/files/${encodeURIComponent(fileId)}?alt=media`, {}, { as: 'text' }),
        request(`${API}/files/${encodeURIComponent(fileId)}?${qs({ fields: 'modifiedTime' })}`),
      ]);
      return { text, modifiedTime: meta.modifiedTime };
    },

    async saveText(fileId, text, mimeType = 'text/plain') {
      const r = await request(
        `${UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=modifiedTime`,
        { method: 'PATCH', headers: { 'Content-Type': `${mimeType}; charset=UTF-8` }, body: text }
      );
      return { modifiedTime: r.modifiedTime };
    },

    async uploadFile(file, folderId) {
      const m = multipart(
        { name: sanitizeName(file.name), parents: [folderId] },
        file,
        file.type || 'application/octet-stream'
      );
      return request(`${UPLOAD}/files?${qs({ uploadType: 'multipart', fields: FIELDS })}`, {
        method: 'POST',
        headers: m.headers,
        body: m.body,
      });
    },

    rename(fileId, name) {
      return request(`${API}/files/${encodeURIComponent(fileId)}?${qs({ fields: FIELDS })}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
    },

    trash(fileId) {
      return request(`${API}/files/${encodeURIComponent(fileId)}?fields=id`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true }),
      });
    },

    async getStartPageToken() {
      const r = await request(`${API}/changes/startPageToken`);
      return r.startPageToken;
    },

    /** Všechny změny od pageToken. Soubor v koši se hlásí jako removed. */
    async listChanges(pageToken) {
      const changes = [];
      let token = pageToken;
      let newStartPageToken;
      while (token) {
        const r = await request(
          `${API}/changes?${qs({
            pageToken: token,
            fields: `nextPageToken,newStartPageToken,changes(fileId,removed,file(${FIELDS},trashed))`,
            spaces: 'drive',
            includeRemoved: 'true',
            pageSize: '1000',
          })}`
        );
        for (const c of r.changes || []) {
          changes.push({
            fileId: c.fileId,
            removed: Boolean(c.removed || c.file?.trashed),
            modifiedTime: c.file?.modifiedTime,
            file: c.file,
          });
        }
        token = r.nextPageToken;
        if (r.newStartPageToken) newStartPageToken = r.newStartPageToken;
      }
      return { changes, newStartPageToken };
    },
  };
}
