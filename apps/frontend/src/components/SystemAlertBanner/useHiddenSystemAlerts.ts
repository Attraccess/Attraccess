import { useSyncExternalStore } from 'react';
import type { SystemAlertDto } from '@attraccess/react-query-client';

type AlertIdentity = Pick<SystemAlertDto, 'key' | 'openedAt'>;

// In memory on purpose: hiding lasts until the next reload and only in this tab.
let hidden: ReadonlySet<string> = new Set();
// The mounted hide button or icon, and whether the banner or icon that just left the page had the keyboard focus.
let control: HTMLButtonElement | null = null;
let focusLost = false;
const listeners = new Set<() => void>();

// A resolved alert that opens again keeps its key but gets a new openedAt, so it counts as a new problem.
const identify = ({ key, openedAt }: AlertIdentity) => `${openedAt} ${key}`;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setHidden(next: ReadonlySet<string>) {
  hidden = next;
  listeners.forEach((listener) => listener());
}

/** Hides the banner for exactly these alerts; the icon replaces it. */
export function hideSystemAlerts(alerts: AlertIdentity[]) {
  control?.focus();
  setHidden(new Set(alerts.map(identify)));
}

/** Brings the banner back in place of the icon. */
export function restoreSystemAlerts() {
  control?.focus();
  setHidden(new Set());
}

/** Forgets what was hidden, for example because the user signed out. */
export function resetHiddenSystemAlerts() {
  if (hidden.size > 0) setHidden(new Set());
}

/**
 * Ref of the banner's hide button and of the icon. Whichever replaces the other takes over its keyboard focus, whether
 * the user clicked or an alert opened or was resolved. React removes the old one and adds the new one in one commit.
 */
export function handOverFocus(element: HTMLButtonElement | null) {
  if (!element) {
    // The banner has more buttons than the one to hide it.
    const leaving = control?.closest('[role="status"]') ?? control;
    focusLost = leaving?.contains(document.activeElement) ?? false;
    control = null;
    // Nothing replaced it in this commit: do not take the focus from the user later.
    queueMicrotask(() => (focusLost = false));
    return;
  }
  control = element;
  if (focusLost) element.focus();
  focusLost = false;
}

/** Which system alerts the user hid until the next reload: shared by SystemAlertBanner and SystemAlertIcon. */
export function useHiddenSystemAlerts() {
  const current = useSyncExternalStore(subscribe, () => hidden);
  return {
    hasHidden: current.size > 0,
    isHidden: (alert: AlertIdentity) => current.has(identify(alert)),
  };
}
