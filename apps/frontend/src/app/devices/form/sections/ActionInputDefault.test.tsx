import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeviceFormContext } from '../DeviceFormContext';
import type { DraftArgument } from '../model/draft';
import { newArgument, newChoice } from '../model/newItems';
import { ActionInputDefault } from './ActionInputDefault';

const PATH = 'actions.0.arguments.0.default';

function show(input: Partial<DraftArgument>) {
  const onChange = vi.fn();
  const form = { issueAt: () => undefined, clearIssue: vi.fn() } as never;
  render(
    <DeviceFormContext value={form}>
      <ActionInputDefault path={PATH} input={{ ...newArgument([]), ...input }} onChange={onChange} />
    </DeviceFormContext>,
  );
  return onChange;
}

const field = () => document.querySelector(`[data-cy="device-field-${PATH}"]`) as HTMLElement;
const choose = async (name: string) => {
  await userEvent.click(field().querySelector('button') ?? field());
  await userEvent.click(await screen.findByRole('option', { name }));
};

afterEach(cleanup);

describe('the default of an action input', () => {
  it('is a text', () => {
    const onChange = show({ type: 'text', textDefault: 'Hello' });
    expect(field()).toHaveValue('Hello');
    fireEvent.change(field(), { target: { value: 'Bye' } });
    expect(onChange).toHaveBeenCalledWith({ textDefault: 'Bye' });
  });

  it.each(['number', 'duration'] as const)('is a number for a %s', async (type) => {
    const onChange = show({ type, numberDefault: 5 });
    expect(field()).toHaveValue('5');
    await userEvent.clear(field());
    await userEvent.type(field(), '7{Tab}');
    expect(onChange).toHaveBeenLastCalledWith({ numberDefault: 7 });
  });

  it('is yes, no or nothing for a boolean', async () => {
    const onChange = show({ type: 'boolean', booleanDefault: true });
    await choose('No');
    expect(onChange).toHaveBeenLastCalledWith({ booleanDefault: false });
    await choose('None');
    expect(onChange).toHaveBeenLastCalledWith({ booleanDefault: null });
  });

  it('is one of the choices that are filled in, or nothing', async () => {
    const options = [
      { ...newChoice(), value: 'slow', name: 'Slow' },
      { ...newChoice(), value: 'fast', name: '' },
      { ...newChoice(), value: '', name: 'Empty' },
    ];
    const onChange = show({ type: 'choice', options, textDefault: 'slow' });
    await choose('fast');
    expect(onChange).toHaveBeenLastCalledWith({ textDefault: 'fast' });
    await userEvent.click(field().querySelector('button') ?? field());
    expect(screen.queryByRole('option', { name: 'Empty' })).toBeNull();
    await userEvent.click(await screen.findByRole('option', { name: 'None' }));
    expect(onChange).toHaveBeenLastCalledWith({ textDefault: '' });
  });
});
