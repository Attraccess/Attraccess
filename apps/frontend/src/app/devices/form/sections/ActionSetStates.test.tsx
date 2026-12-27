import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeviceFormContext } from '../DeviceFormContext';
import type { DraftAction, DraftState } from '../model/draft';
import { newAction, newArgument, newState, newStateOption } from '../model/newItems';
import { newSetState, setsDefinitionOf } from '../model/setStates';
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
function show(given: Partial<DraftAction<unknown>> = {}, states = STATES, wrong: Record<string, string> = {}) {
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
  function Page() {
    const [issues, setIssues] = useState(wrong);
    const clearIssue = (path: string) => setIssues(({ [path]: _, ...others }) => others);
    return (
      <DeviceFormContext value={{ issueAt: (path: string) => issues[path], clearIssue, clearIssues: vi.fn() } as never}>
        <Form />
      </DeviceFormContext>
    );
  }
  render(<Page />);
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

  it('says that on and off are restored without an entry', () => {
    show({ key: 'on' });
    expect(screen.getByText(/recognises this action as on or off and restores that/)).toBeInTheDocument();
    cleanup();
    show();
    expect(screen.queryByText(/recognises this action/)).toBeNull();
  });

  it('takes back what was wrong with an entry once either choice changes', async () => {
    const entry = newSetState(STATES, []);
    const wrong = {
      [`${PATH}.0.state`]: 'Choose a state.',
      [`${PATH}.0.value`]: 'Choose what the state becomes.',
    };
    show({ sets: [{ ...entry, stateUid: 'gone' }] }, STATES, wrong);
    expect(screen.getByText('Choose a state.')).toBeInTheDocument();
    expect(screen.getByText('Choose what the state becomes.')).toBeInTheDocument();
    // The place of the message is no field any more while "Level" has a fixed value, and is one again for "On".
    await choose('0.state', 'Level');
    await choose('0.state', 'On');
    expect(screen.queryByText(/^Choose /)).toBeNull();
    cleanup();
    show({ sets: [{ ...entry, stateUid: 'gone' }] }, STATES, wrong);
    await choose('0.value', 'Off');
    expect(screen.queryByText(/^Choose /)).toBeNull();
  });

  it('says on or off for a value the state cannot have', () => {
    const mode = STATES[2];
    show({ sets: [{ ...newSetState([mode], []), value: true }] });
    expect(field('0.value')).toHaveTextContent('On');
    expect(field('0.value')).not.toHaveTextContent('true');
  });

  it('says that nothing is remembered from an input a flow may leave empty', async () => {
    const speed = { ...newArgument([]), key: 'speed', name: 'Speed', required: false };
    show({ arguments: [speed, { ...speed, uid: 'preset', name: 'Preset', textDefault: '5' }] });
    await add();
    await choose('0.value', 'What the input “Speed” says');
    expect(screen.getByText(/nothing is remembered/)).toBeInTheDocument();
    await choose('0.value', 'What the input “Preset” says');
    expect(screen.queryByText(/nothing is remembered/)).toBeNull();
  });
});
