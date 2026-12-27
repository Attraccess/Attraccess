// Tells whether a slice was made from what the project holds now.
import { createHash } from 'node:crypto';
import { canonical } from '../../shared/slicer/revision';

export const hashOf = (value: unknown): string => createHash('sha256').update(canonical(value)).digest('hex');
