import { describe, expect, it } from 'vitest';
import de from './de.json';
import en from './en.json';

type Texts = { [key: string]: string | Texts };

/** Every text with its dotted key. */
function entries(value: Texts, path = ''): [string, string][] {
  return Object.entries(value).flatMap(([key, entry]) =>
    typeof entry === 'object' ? entries(entry, `${path}${key}.`) : [[`${path}${key}`, entry] as [string, string]],
  );
}

describe.each([
  ['en', en as Texts],
  ['de', de as Texts],
])('node texts (%s)', (_locale, translations) => {
  const texts = entries(translations);
  const descriptions = texts.filter(([key]) => key.startsWith('nodes.') && key.endsWith('.description'));

  it('has node descriptions to check', () => {
    expect(descriptions.length).toBeGreaterThan(40);
  });

  // A description says in everyday words what a node does; field paths and expressions belong in the settings.
  it.each(descriptions)('describes %s in plain words', (_key, text) => {
    expect(text).not.toContain('{{');
    expect(text).not.toMatch(/payload/i);
    expect(text).not.toMatch(/template/i);
    expect(text).not.toMatch(/\b[a-z]+\.[a-zA-Z]+/);
  });

  it('does not say on labels or help texts that a field takes templates', () => {
    const fieldTexts = texts.filter(([key]) => /\.(label|helpText)$/.test(key));
    for (const [key, text] of fieldTexts) {
      expect(text, key).not.toMatch(/Templates erlaubt|templates allowed/i);
    }
  });
});

// Every German text of the flow editor, not only the node texts: the insert-value picker, the node view, edit mode...
const germanFiles = import.meta.glob<Texts>('../**/de.json', { eager: true, import: 'default' });

it('finds the German texts of the flow editor', () => {
  expect(Object.keys(germanFiles)).toEqual(
    expect.arrayContaining(['../insertValue/de.json', '../editSession/de.json', './editor/view/de.json', './de.json']),
  );
});

it.each(Object.keys(germanFiles).sort())('addresses German readers formally in %s', (path) => {
  for (const [key, text] of entries(germanFiles[path])) {
    expect(text, key).not.toMatch(/\b(du|dein\w*|dich|dir)\b/i);
  }
});
