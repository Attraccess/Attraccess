import { MOTION_STORAGE_KEY, MotionSetting, parseMotionSetting } from './motionSetting';

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
const listeners = new Set<() => void>();
// Blocked storage keeps working for the session.
let memory: MotionSetting | undefined;
let storageListening = false;

function readStored(): MotionSetting {
  try {
    return parseMotionSetting(localStorage.getItem(MOTION_STORAGE_KEY));
  } catch {
    return memory ?? 'system';
  }
}

function emit() {
  listeners.forEach((listener) => listener());
}

function onStorage(event: StorageEvent) {
  if (event.key === MOTION_STORAGE_KEY || event.key === null) {
    memory = undefined;
    emit();
  }
}

export function subscribeMotionSetting(listener: () => void) {
  listeners.add(listener);
  if (!storageListening) {
    window.addEventListener('storage', onStorage);
    storageListening = true;
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener('storage', onStorage);
      storageListening = false;
    }
  };
}

export function getMotionSetting(): MotionSetting {
  return memory ?? readStored();
}

export function setMotionSetting(setting: MotionSetting) {
  memory = setting;
  try {
    localStorage.setItem(MOTION_STORAGE_KEY, setting);
    memory = undefined;
  } catch {
    // Keep the choice for this session when browser storage is blocked.
  }
  emit();
}

const media = () => (typeof window.matchMedia === 'function' ? window.matchMedia(REDUCED_QUERY) : undefined);

export function subscribePrefersReducedMotion(listener: () => void) {
  const query = media();
  query?.addEventListener('change', listener);
  return () => query?.removeEventListener('change', listener);
}

export const getPrefersReducedMotion = () => media()?.matches ?? false;
