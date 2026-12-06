const STORAGE_KEY = 'attraccess.plugins.removed';

/** What a removal that reloaded the page left to report. */
export interface PluginRemovalNote {
  /** Plugins whose data could not be deleted completely. */
  dataDeletionIncomplete: string[];
}

/**
 * A removal reloads the page right away, which would swallow its toasts. The note survives the reload in this
 * tab, so the plugins page can show them once it is back. Without browser storage the toasts are skipped; the
 * restart banner still shows, and leftover data is listed under the data of removed plugins.
 */
export function rememberPluginRemoval(dataDeletionIncomplete: string[] = []): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ dataDeletionIncomplete }));
  } catch {
    // Storage unavailable: the banner alone tells the admin what is pending.
  }
}

/** The note of a removal that happened just before this page load, or null; reading the note clears it. */
export function takePluginRemoval(): PluginRemovalNote | null {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    if (stored === null) return null;
    let incomplete: unknown = [];
    try {
      incomplete = (JSON.parse(stored) as { dataDeletionIncomplete?: unknown })?.dataDeletionIncomplete;
    } catch {
      // A note from an older page version: a removal without data to report.
    }
    return {
      dataDeletionIncomplete: Array.isArray(incomplete)
        ? incomplete.filter((name): name is string => typeof name === 'string')
        : [],
    };
  } catch {
    return null;
  }
}
