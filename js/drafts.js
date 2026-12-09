// Rozepsaný (neuložený) text se drží i v localStorage,
// takže se neztratí ani při vypršení přihlášení nebo zavření stránky.

const KEY = 'poznamky.draft';

export function createDrafts(storage) {
  return {
    save(draft) {
      try {
        storage.setItem(KEY, JSON.stringify(draft));
      } catch {
        /* plné úložiště – nevadí, text je pořád v editoru */
      }
    },
    load() {
      try {
        return JSON.parse(storage.getItem(KEY) || 'null');
      } catch {
        return null;
      }
    },
    clear() {
      storage.removeItem(KEY);
    },
  };
}

/**
 * Co udělat s rozepsaným textem po návratu:
 * 'save' = poznámka se mezitím nezměnila, uložit do ní;
 * 'copy' = změnila se nebo zmizela, uložit jako kopii (nic nepřepsat).
 */
export function resolveDraft(draft, remote) {
  if (!remote.exists) return 'copy';
  return remote.modifiedTime === draft.baseModifiedTime ? 'save' : 'copy';
}
