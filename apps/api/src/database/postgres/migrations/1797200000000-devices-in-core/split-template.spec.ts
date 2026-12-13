import { splitAt, splitTemplate } from './split-template';

describe('the parts of a template', () => {
  const parts = splitTemplate('a/{{input.x}}/b?c=1');

  it('are its fixed texts and its expressions', () => {
    expect(splitTemplate('')).toEqual([]);
    expect(splitTemplate('fixed')).toEqual([{ text: 'fixed' }]);
    expect(parts).toEqual([{ text: 'a/' }, { expression: expect.stringContaining('input.x') }, { text: '/b?c=1' }]);
  });

  it('are split at the first place in the fixed text', () => {
    expect(splitAt(parts, /\?/)).toEqual({ before: [parts[0], parts[1], { text: '/b' }], from: [{ text: '?c=1' }] });
    expect(splitAt(parts, /^a/)).toEqual({ before: [], from: parts });
    // Not inside an expression.
    expect(splitAt(parts, /input/)).toBeNull();
  });
});
