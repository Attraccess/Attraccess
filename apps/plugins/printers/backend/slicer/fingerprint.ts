// Tells whether a slice was made from what the project holds now.
import { createHash } from 'node:crypto';
import type { SliceProjectRow } from '../storage';

/** Keys in a fixed order: the database does not keep the order a JSON value was written in. */
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
};

/** `setup`: what else the slice depends on; null for the project alone. */
export const fingerprint = (project: Pick<SliceProjectRow, 'objects' | 'choices'>, setup: unknown): string =>
  createHash('sha256')
    .update(canonical([project.objects, project.choices, setup]))
    .digest('hex');
