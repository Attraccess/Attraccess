import { describe, expect, it } from 'vitest';
import en from './rbac-catalog.en.json';
import de from './rbac-catalog.de.json';

function leafPaths(node: unknown, prefix = ''): string[] {
  if (node === null || typeof node !== 'object') {
    return [prefix];
  }
  return Object.entries(node).flatMap(([key, value]) => leafPaths(value, prefix ? `${prefix}.${key}` : key));
}

describe('RBAC catalog translations', () => {
  it('has a German text for every English permission, category and role text', () => {
    const german = new Set(leafPaths(de));
    const missing = leafPaths(en).filter((path) => !german.has(path));

    expect(missing).toEqual([]);
  });
});
