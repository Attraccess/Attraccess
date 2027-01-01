import { useRef } from 'react';
import type { PlateObject } from '../../../shared/slicer/types';

const KEYS = ['id', 'meshId', 'name', 'slot', 'paintSlots'] as const;

/** The objects as far as the settings care: the same list while objects are only moved, turned or sized. */
export function useUnplaced(objects: PlateObject[]): PlateObject[] {
  const kept = useRef(objects);
  const isSame =
    kept.current.length === objects.length &&
    objects.every((object, index) => KEYS.every((key) => object[key] === kept.current[index][key]));
  if (!isSame) kept.current = objects;
  return kept.current;
}
