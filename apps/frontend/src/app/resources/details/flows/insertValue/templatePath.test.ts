import Handlebars from 'handlebars';
import { describe, expect, it } from 'vitest';
import { formatTemplatePath, templateExpression } from './templatePath';

/** Renders the expression of a path the way the flow engine does, with one of its helpers registered. */
function render(path: string, data: object): string {
  const engine = Handlebars.create();
  engine.registerHelper('json', (value: unknown) => new engine.SafeString(JSON.stringify(value)));
  return engine.compile(templateExpression(path))(data);
}

describe('formatTemplatePath', () => {
  it('joins plain keys with dots', () => {
    expect(formatTemplatePath(['user', 'name'])).toBe('user.name');
    expect(formatTemplatePath(['device_1', 'value-raw', '$id'])).toBe('device_1.value-raw.$id');
  });

  it('writes keys that are no plain names, and array positions, as segment literals', () => {
    expect(formatTemplatePath(['payload', 'my key'])).toBe('payload.[my key]');
    expect(formatTemplatePath(['items', 0, 'id'])).toBe('items.[0].id');
    expect(formatTemplatePath(['a.b', 'ü'])).toBe('[a.b].[ü]');
    expect(formatTemplatePath(['1st'])).toBe('[1st]');
  });

  it('reads first keys that are literals or helpers as values', () => {
    expect(formatTemplatePath(['json'])).toBe('this.[json]');
    expect(formatTemplatePath(['true', 'x'])).toBe('this.[true].x');
  });

  it('gives up on keys a path cannot hold', () => {
    expect(formatTemplatePath(['a', 'b]c'])).toBeNull();
    expect(formatTemplatePath(['a', ''])).toBeNull();
    expect(formatTemplatePath([])).toBeNull();
  });

  it('produces paths the template engine resolves to the value', () => {
    const data = {
      user: { name: 'Ada' },
      payload: { 'my key': 'spaced', 'a.b': 'dotted' },
      items: [{ id: 'first' }, { id: 'second' }],
      json: 'field named like a helper',
      true: { x: 'field named like a literal' },
      '1st': 'leading digit',
    };
    const cases: Array<[Array<string | number>, string]> = [
      [['user', 'name'], 'Ada'],
      [['payload', 'my key'], 'spaced'],
      [['payload', 'a.b'], 'dotted'],
      [['items', 1, 'id'], 'second'],
      [['json'], 'field named like a helper'],
      [['true', 'x'], 'field named like a literal'],
      [['1st'], 'leading digit'],
    ];
    for (const [segments, expected] of cases) {
      expect(render(formatTemplatePath(segments) as string, data)).toBe(expected);
    }
  });
});
