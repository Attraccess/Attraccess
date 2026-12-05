import { describe, expect, it } from 'vitest';
import { SYSTEM_PERMISSIONS } from '@attraccess/shared';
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

  it.each([
    ['English', en],
    ['German', de],
  ])('has a label and description in %s for every core permission', (_language, catalog) => {
    const translated = new Set(leafPaths(catalog));
    const missing = SYSTEM_PERMISSIONS.flatMap((key) => [
      `permissions.${key}.label`,
      `permissions.${key}.description`,
    ]).filter((path) => !translated.has(path));

    expect(missing).toEqual([]);
  });
});
