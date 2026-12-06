import { describe, expect, it } from 'vitest';
import { fileNameSlug } from './flowImportExport';

describe('fileNameSlug', () => {
  it('keeps letters and digits of any language and turns everything else into dashes', () => {
    expect(fileNameSlug('Main flow')).toBe('main-flow');
    expect(fileNameSlug('  Lüfter / Absaugung (2) ')).toBe('lüfter-absaugung-2');
    expect(fileNameSlug('../../etc')).toBe('etc');
    expect(fileNameSlug('***')).toBe('');
    expect(fileNameSlug('a'.repeat(200))).toHaveLength(60);
  });
});
