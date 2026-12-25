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
    free: /^Free only for private individuals, for their own private hobby.*non-profit.*legally prove.* own non-commercial purposes, not in place of another organization that would have to pay\. These organizations may charge membership and usage fees for their non-profit purpose/,
    size: /5 employees \(two half-time employees count as one, volunteers do not count\) and at most €500,000 .*including grants and donations\. Larger non-profits need a paid license/,
    exception:
      /single year above the limit does not matter, except for new organizations\. The whole organization counts, .*control.* whole university/,
    unusualYear: /prove its status and normally has at most 5 employees/,
    commercial: /Everyone else needs a paid license, also for education and research/,
    trial: /once for up to 30 days\. Do not activate the free license/,
  },
  {
    language: 'German',
    texts: de,
    free: /^Kostenlos nur für Privatpersonen zu eigenen, rein privaten Hobby.*Gemeinnützigkeit rechtlich nachweisen.* eigene, nicht-kommerzielle Zwecke nutzen, nicht anstelle einer anderen Organisation, die zahlen müsste\. Diese Organisationen dürfen für ihren gemeinnützigen Zweck Mitglieds- und Nutzungsgebühren verlangen/,
    size: /5 Beschäftigte \(zwei Halbtagskräfte zählen als eine, Ehrenamtliche zählen nicht\) und höchstens 500\.000 € .*einschließlich Zuschüssen und Spenden\. Größere .* brauchen eine kostenpflichtige/,
    exception:
      /einzelnes Jahr über der Grenze ist unschädlich, außer bei neuen Organisationen\. Es zählt die ganze Organisation, .*beherrscht.* ganze Universität/,
    unusualYear: /nachweisen kann und normalerweise höchstens 5 Beschäftigte/,
    commercial: /Alle anderen brauchen eine kostenpflichtige Lizenz, auch für Bildung und Forschung/,
    trial: /einmalig bis zu 30 Tage testen\. Aktivieren Sie dafür nicht die kostenlose Lizenz/,
  },
])('the license summary in $language', ({ texts, free, size, exception, unusualYear, commercial, trial }) => {
  const { summary, question } = texts.community;

  it('says who may use the license, and who may not', () => {
    expect(summary.free).toMatch(free);
    expect(summary.size).toMatch(size);
    expect(summary.commercial).toMatch(commercial);
    expect(summary.trial).toMatch(trial);
    // It sends companies to an answer that is really there.
    expect(summary.trial).toContain(texts.use.no);
  });

  it('does not turn away one unusual year of an established organization, and says that a part of a large organization is not small', () => {
    expect(texts.use.question).toMatch(unusualYear);
    expect(summary.size).toMatch(exception);
  });

  it('links the full license', () => {
    expect(question).toMatch(/<link>.+<\/link>/);
  });
});
