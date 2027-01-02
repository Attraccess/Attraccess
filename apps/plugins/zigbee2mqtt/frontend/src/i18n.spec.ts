import { expect, it } from 'vitest';
import de from './de.json';
import en from './en.json';

const texts = (value: unknown, path = ''): [string, string][] =>
  typeof value === 'string'
    ? [[path, value]]
    : Object.entries(value as object).flatMap(([key, entry]) => texts(entry, path ? `${path}.${key}` : key));
const placeholders = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort();

it('has every text with the same placeholders in both languages', () => {
  const shape = (value: object) => texts(value).map(([path, text]) => [path, placeholders(text)]);
  expect(shape(de)).toEqual(shape(en));
});
