import { splitTemplate } from './split-template';

describe('the parts of a template', () => {
  it('are its fixed texts and its expressions', () => {
    expect(splitTemplate('')).toEqual([]);
    expect(splitTemplate('fixed')).toEqual([{ text: 'fixed' }]);
    expect(splitTemplate('a/{{input.x}}/b?c=1')).toEqual([
      { text: 'a/' },
      { expression: expect.stringContaining('input.x') },
      { text: '/b?c=1' },
    ]);
  });
});
