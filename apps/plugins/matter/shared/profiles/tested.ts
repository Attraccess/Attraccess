// Products Attraccess tested with a profile. Filled by the physical acceptance matrix (ATT-1014). Informational only:
// an untested product with the standard clusters gets the same profiles and is fully usable.
import type { TestedStatus } from './capability-state';
import type { ProfileKey } from './types';

export interface TestedProduct {
  vendorId: number;
  productId: number;
  profileKey: ProfileKey;
}

export const TESTED_BY_ATTRACCESS: readonly TestedProduct[] = [];

export function testedStatus(
  vendorId: number | null,
  productId: number | null,
  profileKey: ProfileKey,
  list: readonly TestedProduct[] = TESTED_BY_ATTRACCESS,
): TestedStatus {
  const tested = list.some(
    (entry) => entry.vendorId === vendorId && entry.productId === productId && entry.profileKey === profileKey,
  );
  return tested ? 'tested_by_attraccess' : 'not_tested';
}
