import {
  generateRecoveryCode,
  normalizeRecoveryCode,
  RECOVERY_CODE_ALPHABET,
  RECOVERY_CODE_LENGTH,
} from './recovery-code';

describe('recovery codes', () => {
  it('generates XXXXX-XXXXX from the unambiguous alphabet only', () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateRecoveryCode();
      expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
      for (const char of code.replace('-', '')) expect(RECOVERY_CODE_ALPHABET).toContain(char);
      expect(code).not.toMatch(/[01OIL]/);
    }
  });

  it('does not repeat itself', () => {
    expect(new Set(Array.from({ length: 500 }, generateRecoveryCode)).size).toBe(500);
  });

  it('normalizes case, spaces and hyphens to the bare code', () => {
    expect(normalizeRecoveryCode('abcde-fghjk')).toBe('ABCDEFGHJK');
    expect(normalizeRecoveryCode(' ABCDE FGHJK ')).toBe('ABCDEFGHJK');
    expect(normalizeRecoveryCode('A-B-C-D-E-F-G-H-J-K')).toBe('ABCDEFGHJK');
    expect(normalizeRecoveryCode(generateRecoveryCode())).toHaveLength(RECOVERY_CODE_LENGTH);
  });

  it.each([
    ['too short', 'ABCDE-FGHJ'],
    ['too long', 'ABCDE-FGHJKM'],
    ['a character outside the alphabet', 'ABCDE-FGHJ0'],
    ['an ambiguous letter', 'ABCDE-FGHJL'],
    ['empty', ''],
    ['punctuation', 'ABCDE_FGHJK'],
  ])('rejects input that is %s', (_name, input) => {
    expect(normalizeRecoveryCode(input)).toBeNull();
  });

  it.each([undefined, null, 12345, {}, ['ABCDE-FGHJK']])('rejects a non-string input (%p)', (input) => {
    expect(normalizeRecoveryCode(input)).toBeNull();
  });
});
