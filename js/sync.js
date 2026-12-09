// Logika synchronizace: co udělat se změnou z jiného zařízení + pravidelné kontroly.

/**
 * Rozhodne, co udělat s otevřenou poznámkou, když přijde změna z Drivu.
 * @returns {'ignore'|'reload'|'conflict'|'closed'}
 */
export function decideRemoteUpdate({ openNoteId, localDirty, baseModifiedTime, change }) {
  if (!openNoteId || !change || change.fileId !== openNoteId) return 'ignore';
  if (change.removed) return 'closed';
  if (change.modifiedTime === baseModifiedTime) return 'ignore'; // to jsem uložil já
  return localDirty ? 'conflict' : 'reload';
}

/**
 * Pravidelně volá tick(), ale jen když je stránka vidět.
 * Používá řetěz setTimeout, takže se dva ticky nikdy nepřekrývají.
 * Když se stránka vrátí z pozadí, zkontroluje změny hned.
 */
export function createPoller({
  tick,
  intervalMs,
  isVisible,
  onVisibilityChange,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (t) => clearTimeout(t),
  onError = () => {},
}) {
  let timer = null;
  let running = false;
  let stopped = true;

  async function run() {
    timer = null;
    if (stopped || running) return;
    if (isVisible()) {
      running = true;
      try {
        await tick();
      } catch (err) {
        onError(err);
      } finally {
        running = false;
      }
    }
    if (!stopped && !timer) timer = setTimer(run, intervalMs);
  }

  function runNow() {
    if (stopped || running) return;
    clearTimer(timer);
    timer = null;
    run();
  }

  onVisibilityChange(() => {
    if (isVisible()) runNow();
  });

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      timer = setTimer(run, 0);
    },
    stop() {
      stopped = true;
      clearTimer(timer);
      timer = null;
    },
    runNow,
  };
}

/**
 * Kontrola těsně před uložením: přepsat smím jen verzi, kterou mám načtenou.
 * @param {string|null} baseModifiedTime verze, ze které vychází text v editoru
 * @param {object|null} meta aktuální metadata z Drivu (null = neexistuje)
 * @returns {'save'|'conflict'|'closed'}
 */
export function decideBeforeSave(baseModifiedTime, meta) {
  if (!meta || meta.trashed) return 'closed';
  if (!baseModifiedTime || meta.modifiedTime !== baseModifiedTime) return 'conflict';
  return 'save';
}
