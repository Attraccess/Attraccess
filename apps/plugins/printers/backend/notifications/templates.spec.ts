import { EMAIL_TEMPLATES } from './templates';

describe('the e-mail templates', () => {
  // As the host's translation editor reads a default text: up to the next double quote.
  const defaults = (source: string) => [...source.matchAll(/\{\{t\s+"([^"]+)"\s+"([^"]*)"/g)];

  it.each(EMAIL_TEMPLATES)('$id shows its whole default texts to translators and links to the printer', (template) => {
    const source = `${template.subject}\n${template.body}`;
    expect(source).not.toContain('\\');
    const keys = defaults(source).map(([, key]) => key);
    expect(keys).toEqual(['subject', 'greeting', 'text', 'button']);
    expect(Object.keys(template.translations.de).sort()).toEqual([...keys].sort());
    expect(template.body).toContain('<mj-button href="{{host.frontend}}{{printer.path}}"');
  });
});
