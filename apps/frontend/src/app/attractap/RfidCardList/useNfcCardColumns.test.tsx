import { renderHook } from '@testing-library/react';
import { sortRows } from '@attraccess/plugins-frontend-ui';
import type { NfcCard } from '@attraccess/react-query-client';
import { describe, expect, it, vi } from 'vitest';
import { useNfcCardColumns } from './useNfcCardColumns';

describe('useNfcCardColumns', () => {
  it('sorts hex UIDs character by character, not as numbers', () => {
    const { result } = renderHook(() => useNfcCardColumns(vi.fn()));
    const cards = ['0000000036AF36', '00000000247AE0', '0000000012468A', '04A1B2C3'].map(
      (uid, index) => ({ id: index + 1, uid }) as NfcCard,
    );

    const ascending = sortRows(cards, result.current, { column: 'uid', direction: 'ascending' });
    const descending = sortRows(cards, result.current, { column: 'uid', direction: 'descending' });

    expect(ascending.map((card) => card.uid)).toEqual([
      '0000000012468A',
      '00000000247AE0',
      '0000000036AF36',
      '04A1B2C3',
    ]);
    expect(descending.map((card) => card.uid)).toEqual([
      '04A1B2C3',
      '0000000036AF36',
      '00000000247AE0',
      '0000000012468A',
    ]);
  });
});
