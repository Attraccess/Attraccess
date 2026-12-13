import { cut, shortText, uniqueName } from './names';

describe('names of the migration', () => {
  it('never keep half of an emoji, which PostgreSQL refuses', () => {
    expect(cut('ab😀', 3)).toBe('ab');
    expect(cut('ab😀', 4)).toBe('ab😀');
    expect(shortText(`${'x'.repeat(58)}😀 and more`, 60)).toBe(`${'x'.repeat(58)}…`);
    expect(uniqueName(`${'x'.repeat(199)}😀`, new Set())).toBe('x'.repeat(199));
  });
});
