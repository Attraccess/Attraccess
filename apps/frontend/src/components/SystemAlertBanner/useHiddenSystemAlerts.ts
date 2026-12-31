import { useSyncExternalStore } from 'react';
import type { SystemAlertDto } from '@attraccess/react-query-client';

type AlertIdentity = Pick<SystemAlertDto, 'key' | 'openedAt'>;

// In memory on purpose: hiding lasts until the next reload and only in this tab.
let hidden: ReadonlySet<string> = new Set();
let focusTarget: 'banner' | 'icon' | null = null;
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

/** Hides the banner for exactly these alerts; the icon that replaces it takes the keyboard focus. */
export function hideSystemAlerts(alerts: AlertIdentity[]) {
  focusTarget = 'icon';
  setHidden(new Set(alerts.map(identify)));
}

/** Brings the banner back; its hide button takes the keyboard focus. */
export function restoreSystemAlerts() {
  focusTarget = 'banner';
  setHidden(new Set());
}

/** Forgets what was hidden without moving the focus, for example because the user signed out. */
export function resetHiddenSystemAlerts() {
  focusTarget = null;
  if (hidden.size > 0) setHidden(new Set());
}

function takeFocus(target: 'banner' | 'icon', element: HTMLButtonElement | null) {
  if (!element || focusTarget !== target) return;
  focusTarget = null;
  element.focus();
}

/** Ref of the banner's hide button: focuses it when the banner was just restored. */
export const focusRestoredBanner = (element: HTMLButtonElement | null) => takeFocus('banner', element);

/** Ref of the icon: focuses it when the banner was just hidden. */
export const focusHiddenIcon = (element: HTMLButtonElement | null) => takeFocus('icon', element);

/** Which system alerts the user hid until the next reload: shared by SystemAlertBanner and SystemAlertIcon. */
export function useHiddenSystemAlerts() {
  const current = useSyncExternalStore(subscribe, () => hidden);
  return {
    hasHidden: current.size > 0,
    isHidden: (alert: AlertIdentity) => current.has(identify(alert)),
  };
}
