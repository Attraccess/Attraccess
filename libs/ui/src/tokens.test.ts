import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, 'tokens.css'), 'utf8');

/** The declarations of the first rule whose selector list ends with `selector`. */
function rule(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

// HeroUI sets these itself, so a theme that leaves them out looks different after an update without any error.
describe('theme tokens', () => {
  it.each(["[data-theme='default']", "[data-theme='dark']"])('themes the field and tab fill in %s', (selector) => {
    expect(rule(selector)).toContain('--fill: var(--default);');
    expect(rule(selector)).toContain('--fill-hover: var(--default-hover);');
  });

  it('keeps a nested dark area free of shadows', () => {
    const nested = rule(":not(:root):is(.dark, [data-theme='dark'])");
    expect(nested).toContain('--surface-shadow: 0 0 0 0 transparent inset;');
    expect(nested).toContain('--field-shadow: 0 0 0 0 transparent inset;');
  });

  it('keeps the border of filled cards', () => {
    expect(rule('.card--secondary,\n  .card--tertiary')).toContain('box-shadow: var(--surface-shadow);');
  });
});
