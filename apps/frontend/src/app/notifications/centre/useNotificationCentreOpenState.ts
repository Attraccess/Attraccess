import { useSyncExternalStore } from 'react';

// One drawer per tab, so the state lives in the module rather than in a provider.
let open = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Opens or closes the notification centre wherever it was asked from. */
export function setNotificationCentreOpen(next: boolean) {
  if (open === next) return;
  open = next;
  listeners.forEach((listener) => listener());
}

/** Whether the notification centre drawer is open: shared by NotificationBell, SystemAlertBanner and NotificationCentreDrawer. */
export function useNotificationCentreOpenState(): [boolean, (open: boolean) => void] {
  const isOpen = useSyncExternalStore(subscribe, () => open);
  return [isOpen, setNotificationCentreOpen];
}
