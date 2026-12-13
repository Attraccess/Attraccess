import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// The shared translation helper only pluralises `{ one, many }` objects. A `{ one, other }` object is read as a nested
// group, so t('key', { count }) logs "Missing translation" and shows "!!! key !!!".
function jsonFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : jsonFiles(full);
    return entry.name.endsWith('.json') ? [full] : [];
  });
}

function wrongPluralKeys(value: unknown, trail: string): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const record = value as Record<string, unknown>;
  const own = 'one' in record && !('many' in record) ? [trail] : [];
  return [...own, ...Object.entries(record).flatMap(([key, child]) => wrongPluralKeys(child, `${trail}.${key}`))];
}

describe('translation plural shape', () => {
  it('uses { one, many } for every plural in the app translations', () => {
    const root = path.resolve(__dirname, '..');
    const wrong = jsonFiles(root).flatMap((file) => {
      try {
        return wrongPluralKeys(JSON.parse(readFileSync(file, 'utf8')), path.relative(root, file));
      } catch {
        return [];
      }
    });
    expect(wrong).toEqual([]);
  });
});
