import { expect, it } from 'vitest';
import { normalizeRecoveryText } from './normalizeRecoveryText';

it('collapses line breaks and whitespace runs like the server and counts code points', () => {
  expect(normalizeRecoveryText('  lost\n\n  phone\t ')).toEqual({ text: 'lost phone', length: 10 });
  expect(normalizeRecoveryText('😀😀😀').length).toBe(3);
  expect(normalizeRecoveryText(' \n\t ').length).toBe(0);
});
