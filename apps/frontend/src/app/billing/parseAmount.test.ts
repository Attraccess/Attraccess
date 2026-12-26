import { expect, it } from 'vitest';
import { parseAmount } from './parseAmount';

it.each([
  ['5', 500],
  ['5.00', 500],
  ['5,5', 550],
  [' 12,34 ', 1234],
  ['.5', 50],
  ['05', 500],
  ['-5', -500],
  ['-0,01', -1],
  ['0', 0],
  ['-0', 0],
])('reads %s as %d minor units', (text, minor) => {
  expect(parseAmount(text, 2)).toBe(minor);
});

it.each(['', '-', ',', '0.001', '1.000', '1,000.00', '1.000,00', '1e3', '5 €', '--5', '90071992547409.93'])(
  'refuses "%s"',
  (text) => {
    expect(parseAmount(text, 2)).toBeNull();
  },
);

it('takes no decimals for a currency without a minor unit', () => {
  expect(parseAmount('5', 0)).toBe(5);
  expect(parseAmount('5,5', 0)).toBeNull();
});
