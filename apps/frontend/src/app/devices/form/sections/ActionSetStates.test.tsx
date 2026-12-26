import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeviceFormContext } from '../DeviceFormContext';
import type { DraftAction, DraftState } from '../model/draft';
import { newAction, newArgument, newState, newStateOption } from '../model/newItems';
import { setsDefinitionOf } from '../model/setStates';
import { ActionSetStates } from './ActionSetStates';

const PATH = 'actions.0.sets';
const stateOf = (key: string, type: DraftState<unknown>['type'], more: Partial<DraftState<unknown>> = {}) => ({
  ...newState([], {}),
  key,
  name: key,
  type,
  ...more,
});
const STATES = [
  stateOf('On', 'boolean'),
  stateOf('Level', 'number'),
  stateOf('Mode', 'enum', { options: [{ ...newStateOption(), match: 'E', name: 'Eco' }] }),
  stateOf('Note', 'text'),
];

/** The fields as the form shows them; returns what they would send. */
function show(given: Partial<DraftAction<unknown>> = {}, states = STATES) {
  let current: DraftAction<unknown> = { ...newAction([], {}), key: 'set', ...given };
  function Form() {
    const [action, setAction] = useState(current);
    current = action;
    const others = ['on', 'off'].map((key) => ({ ...newAction([], {}), key }));
    return (
      <ActionSetStates
        path={PATH}
        action={action}
        siblings={[action, ...others]}
        states={states}
        onChange={(patch) => setAction({ ...action, ...patch })}
      />
    );
  }
  render(
    <DeviceFormContext value={{ issueAt: () => undefined, clearIssue: vi.fn(), clearIssues: vi.fn() } as never}>
      <Form />
    </DeviceFormContext>,
  );
  return () => setsDefinitionOf(current, states);
}
const field = (place: string) => document.querySelector(`[data-cy="device-field-${PATH}.${place}"]`) as HTMLElement;
const choose = async (place: string, name: string) => {
  await userEvent.click(field(place).querySelector('button') ?? field(place));
  await userEvent.click(await screen.findByRole('option', { name }));
};
const add = () => userEvent.click(screen.getByRole('button', { name: 'Add state' }));

afterEach(cleanup);

describe('"Sets state" of an action', () => {
  it('sets the on/off state, and can be taken away again', async () => {
    const sent = show();
    await add();
    await choose('0.value', 'Off');
    expect(sent()).toEqual([{ state: 'On', value: false, argument: null }]);
    await userEvent.click(screen.getByRole('button', { name: 'Remove On from what is set' }));
    expect(sent()).toEqual([]);
  });

  it('sets what the flow passes, a choice, or always the same value', async () => {
    const sent = show({ arguments: [{ ...newArgument([]), key: 'speed', name: 'Speed' }] });
    await add();
    await choose('0.state', 'Level');
    await choose('0.value.from', 'What the input “Speed” says');
    expect(sent()).toEqual([{ state: 'Level', value: null, argument: 'speed' }]);
    await choose('0.value', 'Always the same value');
    await userEvent.type(field('0.value'), '7{Tab}');
    expect(sent()).toEqual([{ state: 'Level', value: 7, argument: null }]);
    await choose('0.state', 'Mode');
    await choose('0.value', 'Eco');
    expect(sent()).toEqual([{ state: 'Mode', value: 'E', argument: null }]);
    await choose('0.state', 'Note');
    await userEvent.type(field('0.value'), 'busy');
    expect(sent()).toEqual([{ state: 'Note', value: 'busy', argument: null }]);
  });

  it('names a state the device does not report', async () => {
    const sent = show({}, []);
    await add();
    await userEvent.type(field('0.state'), 'relay');
    await choose('0.value', 'On');
    expect(sent()).toEqual([{ state: 'relay', value: true, argument: null }]);
  });

  it('says that on and off need nothing', () => {
    show({ key: 'on' });
    expect(screen.getByText(/recognised as on or off/)).toBeInTheDocument();
    cleanup();
    show();
    expect(screen.queryByText(/recognised as on or off/)).toBeNull();
  });
});
