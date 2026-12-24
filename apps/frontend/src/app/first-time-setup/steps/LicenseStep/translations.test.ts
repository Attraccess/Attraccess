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
    free: /^Free only for private individuals, for their own private hobby.*non-profit.*legally prove/,
    commercial: /Everyone else needs a paid license, also for education and research/,
    trial: /30 days\. Do not activate the free license/,
  },
  {
    language: 'German',
    texts: de,
    free: /^Kostenlos nur für Privatpersonen zu eigenen, rein privaten Hobby.*Gemeinnützigkeit rechtlich nachweisen/,
    commercial: /Alle anderen brauchen eine kostenpflichtige Lizenz, auch für Bildung und Forschung/,
    trial: /30 Tage testen\. Aktivieren Sie dafür nicht die kostenlose Lizenz/,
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
