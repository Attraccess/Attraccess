import { failureLine, LINE_LENGTH } from '../reader/texts';
import { refusalFailure, textOf } from './refusal';

const url = { en: 'https://example.test/en', de: 'https://example.test/de' };
const said = (result: Parameters<typeof refusalFailure>[0]) => {
  const failure = refusalFailure(result);
  return failure && { ...textOf(failure), help: failure.help };
};

describe('refusalFailure', () => {
  it('says what the printer said, in both languages', () => {
    const text = { en: 'Made-up reason.', de: 'Erfundener Grund.' };
    const failure = said({ outcome: 'rejected', refusal: { code: '0500-4002', text, url } });
    expect(failure?.de).toBe('Der Drucker hat abgelehnt: Erfundener Grund. (0500-4002)');
    expect(failure?.en).toContain('Made-up reason. (0500-4002)');
    expect(failure?.help).toEqual(url);
  });

  it('falls back to the number with its page, the status and a general sentence', () => {
    const numbered = said({ outcome: 'rejected', refusal: { code: '0500-4003', text: null, url } });
    expect(numbered?.de).toContain('0500-4003');
    expect(numbered?.help).toEqual(url);
    expect(said({ outcome: 'rejected', reason: 'status_409' })?.de).toContain('409');
    expect(said({ outcome: 'rejected', reason: 'raw answer http://10.0.0.1' })?.de).toMatch(/Bildschirm/);
    expect(said({ outcome: 'rejected', reason: 'raw answer http://10.0.0.1' })?.de).not.toContain('raw');
    expect(said({ outcome: 'confirmed' })).toBeNull();
  });

  it('fits a line of the reader and keeps the number', () => {
    const text = { en: 'word '.repeat(100), de: 'Wort „Ä“ – '.repeat(60) };
    const failure = refusalFailure({ outcome: 'rejected', refusal: { code: '0500-4002', text, url } });
    const line = failure ? failureLine(failure, 'de') : '';
    expect(line.length).toBeLessThanOrEqual(LINE_LENGTH);
    expect(line).toMatch(/\.\.\. \(0500-4002\)$/);
    expect(line).toMatch(/^[\u0020-\u00ff]+$/);
  });
});
