// Why a saved node cannot move to another device.
import type { DeviceText } from '@attraccess/plugins-backend-sdk';

export type NodeConflict = { code: string; text: DeviceText };

export class ConflictError extends Error {
  constructor(readonly conflict: NodeConflict) {
    super(conflict.text.en);
  }
}

export const conflict = (code: string, en: string, de: string): never => {
  throw new ConflictError({ code, text: { en, de } });
};
