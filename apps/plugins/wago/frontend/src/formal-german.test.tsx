import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/** German UI text addresses the operator formally ("Sie"); these are the informal pronouns. */
const INFORMAL = /\b(du|dein\w*|dich|dir|euch)\b/gi;
/** Words that merely start like an informal pronoun ("deinstalliert", "Deinstallation"). */
const FALSE_POSITIVE = /^deinstall/i;

const directory = import.meta.dirname;
const germanFiles = readdirSync(directory, { recursive: true, encoding: 'utf8' })
  .filter((file) => file === 'de.json' || file.endsWith('.de.json'))
  .sort();

function* strings(value: unknown, path: string): Generator<[string, string]> {
  if (typeof value === 'string') yield [path, value];
  else if (Array.isArray(value)) for (const [index, item] of value.entries()) yield* strings(item, `${path}[${index}]`);
  else if (value && typeof value === 'object')
    for (const [key, item] of Object.entries(value)) yield* strings(item, path ? `${path}.${key}` : key);
}

it('finds the German translation files', () => {
  expect(germanFiles).toContain('de.json');
  expect(germanFiles).toContain('commissioning.de.json');
});

it.each(germanFiles)('%s addresses the operator formally', (file) => {
  const json: unknown = JSON.parse(readFileSync(join(directory, file), 'utf8'));
  const informal = [...strings(json, '')].flatMap(([path, text]) =>
    [...text.matchAll(INFORMAL)]
      .filter(([word]) => !FALSE_POSITIVE.test(word))
      .map(([word]) => `${path}: "${word}" in "${text}"`),
  );
  expect(informal).toEqual([]);
});
