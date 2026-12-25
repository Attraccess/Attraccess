import type { PairingDevice } from '../api';

/** Manufacturer and model; null when neither is known. */
export const modelNameOf = ({ manufacturer, model }: PairingDevice) =>
  [manufacturer, model].filter(Boolean).join(' ') || null;
