// Hlavní soubor stránky: propojí přihlášení, Drive, synchronizaci a vzhled.
import {
  CLIENT_ID,
  SCOPES,
  ROOT_NAME,
  PAYSLIP_FOLDER,
  POLL_MS,
  SAVE_DEBOUNCE_MS,
  REQUIRED_SCOPES,
  PAIRDROP_URL,
  PAYSLIP_APP_URL,
} from './config.js';
import { initAuth } from './auth.js';
import { createRequest, AuthError, NetworkError } from './api.js';
import { createDrive, FOLDER_MIME, isNote } from './drive.js';
import { createHome } from './home-ui.js';
import { shouldShowHome } from './welcome.js';
import { decideRemoteUpdate, decideBeforeSave, createPoller } from './sync.js';
import { createDrafts, resolveDraft } from './drafts.js';
import { validateUpload, sanitizeName, detectPlatform, showPayslipApp } from './util.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const WAS_SIGNED_IN = 'poznamky.wasSignedIn';
const LAST_FOLDER = 'poznamky.lastFolder';
const LAST_VIEW = 'poznamky.lastView';
const LAST_NOTE = 'poznamky.lastNote';
const LAST_ACTIVE = 'poznamky.lastActive';

// ---------- stav ----------
const S = {
  rootId: null,
  payslipId: null,
  folders: [],
  folderId: null,
  items: [],
  note: null, // { id, name, folderId, base, dirty, saving, again, conflict }
  pageToken: null,
  rootFiles: [],
};

const auth = initAuth({ clientId: CLIENT_ID, scopes: SCOPES, requiredScopes: REQUIRED_SCOPES });
const drafts = createDrafts(localStorage);
const request = createRequest({ getToken: auth.getToken, onAuthError: showRelogin });
const drive = createDrive({ request });
const platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints || 0);

const poller = createPoller({
  tick,
  intervalMs: POLL_MS,
  isVisible: () => document.visibilityState === 'visible',
  onVisibilityChange: (cb) => document.addEventListener('visibilitychange', cb),
  onError: handleError,
});

// ---------- malé pomocníky pro vzhled ----------
function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) e.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== undefined) e.append(c);
  return e;
}

function setSync(state, label) {
  const s = $('#sync');
  s.dataset.state = state;
  s.querySelector('.label').textContent = label;
  s.title = label;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3500);
}

function showBanner(text, btnText, onClick) {
  $('#banner-text').textContent = text;
  const b = $('#banner-btn');
  b.textContent = btnText;
  b.onclick = onClick;
  $('#banner').hidden = false;
}

/** Jednoduchý dialog. input=true -> vrátí text nebo null; jinak true/false. */
function ask({ title, text = '', value = '', okText = 'OK', input = true, danger = false }) {
  const dlg = $('#dlg');
  $('#dlg-title').textContent = title;
  $('#dlg-text').textContent = text;
  $('#dlg-text').hidden = !text;
  const inp = $('#dlg-input');
  inp.hidden = !input;
  inp.value = value;
  const ok = $('#dlg-ok');
  ok.textContent = okText;
  ok.classList.toggle('danger', danger);
  dlg.returnValue = '';
  return new Promise((resolve) => {
    dlg.addEventListener(
      'close',
      () => {
        if (dlg.returnValue !== 'ok') return resolve(input ? null : false);
        resolve(input ? inp.value.trim() || null : true);
      },
      { once: true }
    );
    dlg.showModal();
    if (input) {
      inp.focus();
      inp.select();
    }
  });
}

function setView(view) {
  $('#layout').dataset.view = view;
  $('#btn-back').hidden = !isMobile() || view === 'folders';
  $('#nav-home').classList.toggle('active', view === 'home');
  if (view === 'folders') $('#title').textContent = 'Moje poznámky';
  if (view === 'home') $('#title').textContent = 'Domů';
  if (view === 'notes') $('#title').textContent = currentFolderName();
  if (view === 'editor') $('#title').textContent = S.note?.name || '';
  if (view !== 'folders') localStorage.setItem(LAST_VIEW, view);
  if (view === 'home') home.refresh();
}

/** Zapamatuje si, že jsem stránku právě používal (kvůli „Domů po hodině“). */
let lastActiveWrite = 0;
function markActive() {
  const now = Date.now();
  if (now - lastActiveWrite < 30000) return;
  lastActiveWrite = now;
  localStorage.setItem(LAST_ACTIVE, String(now));
}

const isMobile = () => window.matchMedia('(max-width: 800px)').matches;

function displayName(file) {
  return isNote(file) ? file.name.replace(/\.txt$/i, '') : file.name;
}

function currentFolderName() {
  return S.folders.find((f) => f.id === S.folderId)?.name || '';
}

function fileIcon(file) {
  if (file.mimeType === FOLDER_MIME) return file.id === S.payslipId ? '💰' : '📁';
  if (isNote(file)) return '📝';
  const n = file.name.toLowerCase();
  if (/\.pdf$/.test(n)) return '📕';
  if (/\.(docx?|odt|rtf)$/.test(n)) return '📘';
  if (/\.(xlsx?|ods|csv)$/.test(n)) return '📗';
  if (/\.(pptx?|odp)$/.test(n)) return '📙';
  if (/^image\//.test(file.mimeType)) return '🖼️';
  return '📎';
}

function formatSize(bytes) {
  const b = Number(bytes);
  if (!b) return '';
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} kB`;
  return `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

const dateFmt = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' });

// ---------- chyby a přihlášení ----------
function handleError(err) {
  if (err instanceof AuthError) return; // řeší showRelogin
  if (err instanceof NetworkError) {
    setSync('offline', S.note?.dirty ? 'Bez internetu – uložím později' : 'Bez internetu');
    return;
  }
  console.error(err);
  setSync('error', 'Chyba');
  toast(err.message || String(err));
}

let reloginShown = false;
function showRelogin() {
  if (reloginShown) return;
  reloginShown = true;
  poller.stop();
  persistDraft();
  setSync('error', 'Přihlas se znovu');
  showBanner('Přihlášení vypršelo. Rozepsaný text je uložený v tomhle zařízení.', 'Přihlásit znovu', () => {
    persistDraft();
    auth.signIn();
  });
}

// ---------- hlavní stránka ----------
const home = createHome({ $, el, request, drive, auth, toast, ask, handleError });

// ---------- start ----------
function showLogin(error) {
  $('#login').hidden = false;
  $('#app').hidden = true;
  if (error) {
    const e = $('#login-error');
    e.hidden = false;
    e.textContent =
      error === 'access_denied' ? 'Přihlášení bylo zrušeno.' : `Přihlášení se nepovedlo (${error}).`;
  }
}

async function start() {
  localStorage.setItem(WAS_SIGNED_IN, '1');
  $('#login').hidden = true;
  $('#app').hidden = false;
  setSync('busy', 'Načítám…');

  // odkazy
  $$('.js-pairdrop').forEach((a) => (a.href = PAIRDROP_URL));
  $$('.js-payslip-app').forEach((a) => {
    a.href = PAYSLIP_APP_URL;
    if (!showPayslipApp(platform)) a.hidden = true;
  });

  // hlídání konce přihlášení
  const msLeft = auth.expiresAt() - Date.now() - 30000;
  setTimeout(showRelogin, Math.max(0, msLeft));

  try {
    S.rootId = await drive.ensureFolder(ROOT_NAME, null);
    S.payslipId = await drive.ensureFolder(PAYSLIP_FOLDER, S.rootId);
    S.pageToken = await drive.getStartPageToken();
    await loadFolders();
    if (!S.folders.some((f) => f.id !== S.payslipId)) {
      await drive.createFolder('Obecné', S.rootId);
      await loadFolders();
    }
    const last = localStorage.getItem(LAST_FOLDER);
    const first = S.folders.find((f) => f.id === last) || S.folders.find((f) => f.id !== S.payslipId);
    await openFolder(first.id, { switchView: false });

    await home.init({ rootId: S.rootId, rootFiles: S.rootFiles });

    // po víc než hodině Domů, jinak tam, kde jsem skončil
    const lastActive = Number(localStorage.getItem(LAST_ACTIVE)) || null;
    const lastView = localStorage.getItem(LAST_VIEW);
    if (shouldShowHome(lastActive) || !lastView || lastView === 'home') {
      setView('home');
    } else {
      setView('notes');
      const lastNote = localStorage.getItem(LAST_NOTE);
      if (lastView === 'editor' && lastNote && !drafts.load()) {
        const meta = await drive.getMeta(lastNote).catch(() => null);
        if (meta && !meta.trashed) await openNote(meta);
      }
    }
    markActive();

    const draft = drafts.load();
    if (draft) await restoreDraft(draft);

    setSync('ok', 'Synchronizováno');
    poller.start();
    setInterval(() => {
      if ($('#layout').dataset.view === 'home' && document.visibilityState === 'visible') home.refresh();
    }, 60000);
  } catch (err) {
    handleError(err);
  }
}

// ---------- složky ----------
async function loadFolders() {
  const all = await drive.listChildren(S.rootId);
  S.rootFiles = all;
  S.folders = all
    .filter((f) => f.mimeType === FOLDER_MIME)
    .sort((a, b) => {
      if (a.id === S.payslipId) return 1;
      if (b.id === S.payslipId) return -1;
      return a.name.localeCompare(b.name, 'cs');
    });
  renderFolders();
}

function renderFolders() {
  const ul = $('#folder-list');
  ul.replaceChildren(
    ...S.folders.map((f) =>
      el(
        'li',
        { class: f.id === S.folderId ? 'active' : '', onclick: () => openFolder(f.id) },
        el('span', { class: 'ico' }, fileIcon(f)),
        el('span', { class: 'name' }, f.name)
      )
    )
  );
}

async function openFolder(id, { switchView = true } = {}) {
  S.folderId = id;
  localStorage.setItem(LAST_FOLDER, id);
  renderFolders();
  const isPayslip = id === S.payslipId;
  $('#folder-title').textContent = currentFolderName();
  $('#btn-rename-folder').hidden = isPayslip;
  $('#btn-delete-folder').hidden = isPayslip;
  $('#payslip-inline').hidden = !isPayslip || !showPayslipApp(platform);
  $('#note-list').replaceChildren(el('li', { class: 'muted' }, 'Načítám…'));
  if (switchView) setView('notes');
  try {
    await refreshItems();
  } catch (err) {
    handleError(err);
  }
}

async function refreshItems() {
  if (!S.folderId) return;
  const folderId = S.folderId;
  const items = await drive.listChildren(folderId);
  if (folderId !== S.folderId) return;
  S.items = items.filter((f) => f.mimeType !== FOLDER_MIME);
  renderItems();
}

function renderItems() {
  const ul = $('#note-list');
  if (!S.items.length) {
    ul.replaceChildren(el('li', { class: 'muted' }, S.folderId === S.payslipId ? 'Zatím žádné pásky. Nahraj PDF.' : 'Prázdná složka.'));
    return;
  }
  ul.replaceChildren(
    ...S.items.map((f) => {
      const note = isNote(f);
      const meta = [note ? '' : formatSize(f.size), f.modifiedTime ? dateFmt.format(new Date(f.modifiedTime)) : '']
        .filter(Boolean)
        .join(' · ');
      return el(
        'li',
        {
          class: S.note?.id === f.id ? 'active' : '',
          onclick: () => (note ? openNote(f) : openFile(f)),
        },
        el('span', { class: 'ico' }, fileIcon(f)),
        el('span', { class: 'name', title: f.name }, displayName(f)),
        el('span', { class: 'meta' }, meta),
        note
          ? null
          : el(
              'button',
              {
                class: 'del',
                type: 'button',
                'aria-label': 'Smazat soubor',
                onclick: (e) => {
                  e.stopPropagation();
                  deleteFile(f);
                },
              },
              '✕'
            )
      );
    })
  );
}

async function newFolder() {
  const name = await ask({ title: 'Nová složka', value: '', okText: 'Vytvořit' });
  if (!name) return;
  try {
    const f = await drive.createFolder(name, S.rootId);
    await loadFolders();
    await openFolder(f.id);
  } catch (err) {
    handleError(err);
  }
}

async function renameFolder() {
  const cur = currentFolderName();
  const name = await ask({ title: 'Přejmenovat složku', value: cur, okText: 'Uložit' });
  if (!name || name === cur) return;
  try {
    await drive.rename(S.folderId, sanitizeName(name));
    await loadFolders();
    $('#folder-title').textContent = currentFolderName();
  } catch (err) {
    handleError(err);
  }
}

async function deleteFolder() {
  const ok = await ask({
    title: `Smazat složku „${currentFolderName()}“?`,
    text: 'Složka i s obsahem půjde do koše na Google Drivu (30 dní se dá obnovit).',
    input: false,
    okText: 'Smazat',
    danger: true,
  });
  if (!ok) return;
  try {
    if (S.note && S.note.folderId === S.folderId) closeEditor();
    await drive.trash(S.folderId);
    await loadFolders();
    const next = S.folders.find((f) => f.id !== S.payslipId) || S.folders[0];
    if (next) await openFolder(next.id);
  } catch (err) {
    handleError(err);
  }
}

// ---------- soubory ----------
function openFile(f) {
  if (f.webViewLink) window.open(f.webViewLink, '_blank', 'noopener');
}

async function deleteFile(f) {
  const ok = await ask({
    title: `Smazat „${f.name}“?`,
    text: 'Soubor půjde do koše na Google Drivu.',
    input: false,
    okText: 'Smazat',
    danger: true,
  });
  if (!ok) return;
  try {
    await drive.trash(f.id);
    await refreshItems();
  } catch (err) {
    handleError(err);
  }
}

async function uploadFiles(fileList) {
  const folderId = S.folderId;
  for (const file of Array.from(fileList)) {
    const check = validateUpload(file);
    if (!check.ok) {
      toast(`${file.name}: ${check.error}`);
      continue;
    }
    const li = el('li', { class: 'uploading' }, el('span', { class: 'ico' }, '⏳'), el('span', { class: 'name' }, `Nahrávám ${file.name}…`));
    $('#note-list').prepend(li);
    setSync('busy', 'Nahrávám…');
    try {
      await drive.uploadFile(file, folderId);
      toast(`Nahráno: ${file.name}`);
      setSync('ok', 'Synchronizováno');
    } catch (err) {
      handleError(err);
    } finally {
      li.remove();
    }
  }
  if (folderId === S.folderId) await refreshItems().catch(handleError);
}

// ---------- poznámky ----------
const textarea = () => $('#note-text');
let saveTimer = null;

function persistDraft() {
  const n = S.note;
  if (n && n.dirty) {
    drafts.save({ noteId: n.id, name: n.name, folderId: n.folderId, text: textarea().value, baseModifiedTime: n.base });
  }
}

async function newNote() {
  const name = await ask({ title: 'Nová poznámka', value: '', okText: 'Vytvořit' });
  if (!name) return;
  try {
    const f = await drive.createNote(name, S.folderId, '');
    await refreshItems();
    await openNote(f);
    textarea().focus();
  } catch (err) {
    handleError(err);
  }
}

async function openNote(file) {
  await flushSave();
  if (S.note?.dirty) {
    toast('Poznámku se zatím nepodařilo uložit, zkus to za chvíli.');
    return;
  }
  const folderId = file.parents?.[0] || S.folderId;
  S.note = { id: file.id, name: displayName(file), folderId, base: null, dirty: false, saving: false, conflict: false };
  $('#editor-empty').hidden = true;
  $('#editor').hidden = false;
  $('#conflict').hidden = true;
  $('#note-title').value = S.note.name;
  const ta = textarea();
  ta.value = '';
  ta.placeholder = 'Načítám…';
  ta.disabled = true;
  renderItems();
  localStorage.setItem(LAST_NOTE, file.id);
  setView('editor');
  try {
    const { text, modifiedTime } = await drive.readText(file.id);
    if (S.note?.id !== file.id) return;
    ta.value = text;
    S.note.base = modifiedTime;
    ta.disabled = false;
    ta.placeholder = 'Začni psát…';
  } catch (err) {
    // bez načteného obsahu se nesmí psát, jinak by se přepsal
    if (S.note?.id === file.id) ta.placeholder = 'Poznámku se nepodařilo načíst. Klikni na ni v seznamu znovu.';
    handleError(err);
  }
}

function closeEditor() {
  clearTimeout(saveTimer);
  S.note = null;
  drafts.clear();
  $('#editor').hidden = true;
  $('#editor-empty').hidden = false;
  localStorage.removeItem(LAST_NOTE);
  if ($('#layout').dataset.view === 'editor') setView('notes');
  renderItems();
}

function onType() {
  const n = S.note;
  if (!n) return;
  n.dirty = true;
  persistDraft();
  setSync('dirty', 'Neuloženo');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    save();
  }, SAVE_DEBOUNCE_MS);
}

async function save() {
  const n = S.note;
  if (!n || !n.dirty || n.conflict) return;
  if (n.saving) {
    n.again = true;
    return;
  }
  n.saving = true;
  setSync('busy', 'Ukládám…');
  const text = textarea().value;
  try {
    // přepsat smím jen verzi, kterou mám načtenou – jinak konflikt
    const meta = await drive.getMeta(n.id);
    const check = decideBeforeSave(n.base, meta);
    if (check !== 'save') {
      n.saving = false;
      await handleNoteChange({
        fileId: n.id,
        removed: check === 'closed',
        modifiedTime: meta?.modifiedTime,
        file: meta,
      });
      return;
    }
    const r = await drive.saveText(n.id, text);
    n.base = r.modifiedTime;
    if (S.note === n && textarea().value === text) {
      n.dirty = false;
      drafts.clear();
      setSync('ok', 'Uloženo');
    }
  } catch (err) {
    handleError(err);
  } finally {
    n.saving = false;
    if (n.again) {
      n.again = false;
      save();
    }
  }
}

/** Uloží hned (např. před přepnutím poznámky) a počká na dokončení. */
async function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const n = S.note;
  if (!n) return;
  if (n.dirty && !n.conflict) await save();
  for (let i = 0; i < 100 && n.saving; i++) await new Promise((r) => setTimeout(r, 100));
}

async function renameNote() {
  const n = S.note;
  if (!n) return;
  const name = sanitizeName($('#note-title').value);
  $('#note-title').value = name;
  if (name === n.name) return;
  try {
    const r = await drive.rename(n.id, `${name}.txt`);
    n.name = name;
    // přejmenování mění čas úpravy na Drivu; je to moje změna, ne cizí
    if (!n.saving) n.base = r.modifiedTime;
    if (isMobile()) $('#title').textContent = name;
    await refreshItems();
  } catch (err) {
    handleError(err);
  }
}

async function deleteNote() {
  const n = S.note;
  if (!n) return;
  const ok = await ask({
    title: `Smazat poznámku „${n.name}“?`,
    text: 'Půjde do koše na Google Drivu (30 dní se dá obnovit).',
    input: false,
    okText: 'Smazat',
    danger: true,
  });
  if (!ok) return;
  try {
    clearTimeout(saveTimer);
    await drive.trash(n.id);
    closeEditor();
    await refreshItems();
  } catch (err) {
    handleError(err);
  }
}

// --- změna z jiného zařízení ---
async function handleNoteChange(change) {
  const n = S.note;
  const action = decideRemoteUpdate({
    openNoteId: n.id,
    localDirty: n.dirty,
    baseModifiedTime: n.base,
    change,
  });
  if (action === 'ignore') return;

  if (action === 'closed') {
    if (n.dirty) {
      const copy = await drive.createNote(`${n.name} (obnoveno)`, n.folderId, textarea().value);
      toast('Poznámka byla smazána na jiném zařízení. Tvůj text je uložený jako kopie.');
      n.dirty = false;
      drafts.clear();
      await openNote(copy);
    } else {
      closeEditor();
      toast('Poznámka byla smazána na jiném zařízení.');
    }
    return;
  }

  if (action === 'reload') {
    const { text, modifiedTime } = await drive.readText(n.id);
    if (S.note !== n || n.dirty) return; // mezitím začal psát -> příští kontrola to vyřeší
    const ta = textarea();
    const pos = ta.selectionStart;
    ta.value = text;
    if (document.activeElement === ta) ta.setSelectionRange(Math.min(pos, text.length), Math.min(pos, text.length));
    n.base = modifiedTime;
    if (change.file?.name && document.activeElement !== $('#note-title')) {
      n.name = displayName(change.file);
      $('#note-title').value = n.name;
    }
    return;
  }

  if (action === 'conflict') {
    clearTimeout(saveTimer);
    n.conflict = true;
    $('#conflict').hidden = false;
    setSync('error', 'Konflikt verzí');
  }
}

async function keepMine() {
  const n = S.note;
  if (!n) return;
  try {
    const remote = await drive.readText(n.id);
    await drive.createNote(`${n.name} (kopie z jiného zařízení)`, n.folderId, remote.text);
    n.base = remote.modifiedTime; // cizí verzi mám zálohovanou, smím ji přepsat
    n.conflict = false;
    n.dirty = true;
    $('#conflict').hidden = true;
    await save();
    await refreshItems();
  } catch (err) {
    handleError(err);
  }
}

async function loadTheirs() {
  const n = S.note;
  if (!n) return;
  try {
    await drive.createNote(`${n.name} (moje kopie)`, n.folderId, textarea().value);
    const remote = await drive.readText(n.id);
    textarea().value = remote.text;
    n.base = remote.modifiedTime;
    n.dirty = false;
    n.conflict = false;
    drafts.clear();
    $('#conflict').hidden = true;
    setSync('ok', 'Synchronizováno');
    await refreshItems();
  } catch (err) {
    handleError(err);
  }
}

/** Po návratu (nové přihlášení, znovuotevření) dokončí rozepsaný text. */
async function restoreDraft(draft) {
  const meta = await drive.getMeta(draft.noteId);
  const action = resolveDraft(draft, { exists: Boolean(meta && !meta.trashed), modifiedTime: meta?.modifiedTime });
  if (action === 'save') {
    await openNote(meta);
    textarea().value = draft.text;
    S.note.dirty = true;
    await save();
  } else {
    const folderId = (meta && !meta.trashed && meta.parents?.[0]) || draft.folderId || S.folderId;
    const copy = await drive.createNote(`${draft.name} (obnoveno)`, folderId, draft.text);
    drafts.clear();
    toast('Rozepsaný text jsem uložil jako kopii, protože se poznámka mezitím změnila.');
    await refreshItems();
    await openNote(copy);
  }
}

// ---------- synchronizace ----------
async function tick() {
  // dokončit uložení, které dřív selhalo (např. bez internetu)
  if (S.note?.dirty && !S.note.saving && !S.note.conflict && !saveTimer) await save();

  const { changes, newStartPageToken } = await drive.listChanges(S.pageToken);
  if (newStartPageToken) S.pageToken = newStartPageToken;

  const state = $('#sync').dataset.state;
  if (state === 'offline' || (state === 'error' && !S.note?.conflict && !reloginShown)) {
    setSync('ok', 'Synchronizováno');
  }
  if (!changes.length) return;

  let foldersChanged = false;
  let itemsChanged = false;
  for (const c of changes) {
    const parents = c.file?.parents || [];
    if (c.file?.mimeType === FOLDER_MIME || parents.includes(S.rootId) || S.folders.some((f) => f.id === c.fileId)) {
      foldersChanged = true;
    }
    if (parents.includes(S.folderId) || S.items.some((i) => i.id === c.fileId)) itemsChanged = true;
    if (S.note && c.fileId === S.note.id && !S.note.saving) await handleNoteChange(c);
    if (home.isTodoFile(c.fileId)) await home.onTodoChange(c);
  }

  if (foldersChanged) {
    await loadFolders();
    if (!S.folders.some((f) => f.id === S.folderId)) {
      const next = S.folders.find((f) => f.id !== S.payslipId) || S.folders[0];
      if (next) await openFolder(next.id, { switchView: false });
    } else {
      $('#folder-title').textContent = currentFolderName();
    }
  }
  if (itemsChanged) await refreshItems();
}

// ---------- události ----------
function bindEvents() {
  $('#btn-login').addEventListener('click', () => auth.signIn());
  $$('.js-logout').forEach((b) =>
    b.addEventListener('click', async () => {
      await flushSave();
      auth.signOut();
      localStorage.removeItem(WAS_SIGNED_IN);
      location.reload();
    })
  );
  $('#btn-back').addEventListener('click', () => {
    const v = $('#layout').dataset.view;
    setView(v === 'editor' ? 'notes' : 'folders');
  });
  $('#nav-home').addEventListener('click', () => setView('home'));
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, markActive, { passive: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      lastActiveWrite = 0;
      markActive();
    } else if (S.rootId) {
      // návrat po víc než hodině -> Domů
      const la = Number(localStorage.getItem(LAST_ACTIVE)) || null;
      if (shouldShowHome(la) && !S.note?.dirty) setView('home');
      else if ($('#layout').dataset.view === 'home') home.refresh();
      markActive();
    }
  });
  $('#btn-new-folder').addEventListener('click', newFolder);
  $('#btn-rename-folder').addEventListener('click', renameFolder);
  $('#btn-delete-folder').addEventListener('click', deleteFolder);
  $('#btn-new-note').addEventListener('click', newNote);
  $('#btn-delete-note').addEventListener('click', deleteNote);
  $('#btn-keep-mine').addEventListener('click', keepMine);
  $('#btn-load-theirs').addEventListener('click', loadTheirs);

  textarea().addEventListener('input', onType);
  $('#note-title').addEventListener('change', renameNote);
  $('#note-title').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      textarea().focus();
    }
  });

  $('#file-input').addEventListener('change', (e) => {
    uploadFiles(e.target.files);
    e.target.value = '';
  });
  const drop = $('#col-notes');
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('dragover');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('dragover'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('dragover');
    if (e.dataTransfer?.files?.length) uploadFiles(e.dataTransfer.files);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      persistDraft();
      flushSave();
    }
  });
  window.addEventListener('online', () => poller.runNow());
  window.addEventListener('beforeunload', (e) => {
    if (S.note?.dirty) {
      persistDraft();
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.addEventListener('resize', () => {
    $('#btn-back').hidden = !isMobile() || $('#layout').dataset.view === 'folders';
  });
}

// ---------- spuštění ----------
bindEvents();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

if (auth.getToken()) {
  start();
} else if (!auth.lastError && localStorage.getItem(WAS_SIGNED_IN)) {
  // už jsem se dřív přihlásil -> rovnou zpátky přes Google (bez klikání, pokud je Google přihlášený)
  auth.signIn();
} else {
  showLogin(auth.lastError);
}
