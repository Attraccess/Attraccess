import { describe, expect, it } from 'vitest';
import en from './en.json';
import de from './de.json';

const keys = (value: object, path = ''): string[] =>
  Object.entries(value).flatMap(([key, entry]) =>
    typeof entry === 'object' ? keys(entry, `${path}${key}.`) : [`${path}${key}`],
  );

it('has the same texts in both languages', () => {
  expect(keys(de).sort()).toEqual(keys(en).sort());
});

/** What someone needs to decide without opening LICENSE.md. */
describe.each([
  {
    language: 'English',
    texts: en,
    free: /private individuals and non-profit organizations/,
    commercial: /by a company is commercial/,
    trial: /30 days, but without activating the free license.*need a paid license/,
  },
  {
    language: 'German',
    texts: de,
    free: /Privatpersonen und gemeinnützige Organisationen/,
    commercial: /durch Unternehmen ist kommerziell/,
    trial: /30 Tage testen, aber ohne hier die kostenlose Lizenz zu aktivieren.*kostenpflichtige Lizenz/,
  },
])('the license summary in $language', ({ texts, free, commercial, trial }) => {
  const { summary, question } = texts.community;

  it('says who may use the license, and who may not', () => {
    expect(summary.free).toMatch(free);
    expect(summary.commercial).toMatch(commercial);
    expect(summary.trial).toMatch(trial);
    // It sends companies to an answer that is really there.
    expect(summary.trial).toContain(texts.use.no);
  });

  it('links the full license', () => {
    expect(question).toMatch(/<link>.+<\/link>/);
  });
});
