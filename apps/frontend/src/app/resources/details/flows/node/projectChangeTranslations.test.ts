import { describe, expect, it } from 'vitest';
import de from './de.json';
import en from './en.json';

describe.each([
  ['en', en, /Nothing is billed/],
  ['de', de, /Es wird nichts abgerechnet/],
])('project change trigger translations (%s)', (_locale, translations, nothingBilled) => {
  const usage = translations.nodes.input.resource.usage;

  // Neither change runs the start, stop or takeover flows; the descriptions name those triggers as the editor does.
  it.each(['project-switched', 'project-reassigned'] as const)('says that %s keeps the machine running', (node) => {
    for (const other of [usage.started, usage.stopped, usage.takeover]) {
      expect(usage[node].description).toContain(other.title);
    }
  });

  it('says that moving the whole session bills nothing', () => {
    expect(usage['project-reassigned'].description).toMatch(nothingBilled);
  });
});
