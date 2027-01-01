// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stubLayout } from '../slicer.test-utils';
import { mount } from '../test-utils';
import { SearchSelect, type SearchOption } from './SearchSelect';

beforeEach(stubLayout);
afterEach(cleanup);

const many: SearchOption[] = [
  ...Array.from({ length: 300 }, (_, index) => ({ value: `${index}`, label: `Generic PETG ${index}` })),
  { value: 'matte', label: 'Bambu PLA Matte @BBL A1M', hint: '0.2 mm' },
];
const open = async (value: string | null, onChange = vi.fn()) => {
  mount(<SearchSelect label="Filament" value={value} options={many} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: /Filament/ }));
  return screen.findByRole('searchbox');
};
const names = () => screen.queryAllByRole('option').map((item) => item.textContent);

it('finds words in any order and case, and hands over what is picked', async () => {
  const onChange = vi.fn();
  fireEvent.change(await open('0', onChange), { target: { value: 'matte pla' } });
  expect(names()).toEqual(['Bambu PLA Matte @BBL A1M0.2 mm']);
  fireEvent.click(screen.getByRole('option'));
  expect(onChange).toHaveBeenCalledWith('matte');
});

it('says so when nothing is found', async () => {
  fireEvent.change(await open(null), { target: { value: 'wood' } });
  expect(names().filter((name) => name?.includes('PETG'))).toEqual([]);
  expect(screen.getByText('Nothing matches the search.')).toBeTruthy();
});

it('draws a part of a long list only, with the chosen one on top', async () => {
  await open('matte');
  expect(names()).toHaveLength(100);
  expect(names()[0]).toContain('Bambu PLA Matte');
  expect(screen.getByText(/201/)).toBeTruthy();
});
