import { EMAIL_TEMPLATES, noticeText, percentText } from './messages';

const T_CALL = /\{\{t "([^"]+)" "([^"]*)"((?: \w+=[\w.]+)*)\}\}/g;
const PLACEHOLDER = /\{(\w+)\}/g;
const placeholders = (text: string) => [...text.matchAll(PLACEHOLDER)].map((match) => match[1]).sort();

describe('battery notice texts', () => {
  it.each(EMAIL_TEMPLATES)('$id has a German text for every key, with the same placeholders', (template) => {
    const calls = [...`${template.subject}\n${template.body}`.matchAll(T_CALL)];
    expect(calls.length).toBeGreaterThan(0);
    for (const [, key, english, args] of calls) {
      const german = template.translations.de[key];
      expect(german).toBeDefined();
      expect(placeholders(german)).toEqual(placeholders(english));
      // Every placeholder is passed, and only from declared (or host) variables.
      const passed = [...args.matchAll(/ (\w+)=([\w.]+)/g)];
      expect(passed.map(([, name]) => name).sort()).toEqual(placeholders(english));
      for (const [, , variable] of passed) {
        expect([...template.variables, 'user.displayName']).toContain(variable);
      }
    }
  });

  it('fills the device and the percent into the in-app texts', () => {
    expect(noticeText('critical', 'de', { device: 'Haustür', percent: '8 %' })).toEqual({
      title: 'Batterie kritisch: Haustür',
      body: 'Die Batterie von Haustür ist fast leer (8 %). Ersetzen oder laden Sie sie jetzt, sonst fällt das Gerät aus.',
    });
  });

  it('writes the percent the way the language does, and never the raw charge level when there is no percent', () => {
    expect(percentText(18, 'en')).toBe('18%');
    expect(percentText(18, 'de')).toBe('18 %');
    expect(noticeText('warning', 'en', { device: 'Smoke alarm', percent: percentText(null, 'en') }).body).toBe(
      'The battery of Smoke alarm is low (reported by the device). Plan to replace or charge it.',
    );
    expect(percentText(null, 'de')).toBe('vom Gerät gemeldet');
  });
});
