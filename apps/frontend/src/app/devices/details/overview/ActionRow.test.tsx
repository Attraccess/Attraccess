import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import userEvent from '@testing-library/user-event';
import type { DeviceActionDto, DeviceActionRunDto } from '@attraccess/react-query-client';
import { afterEach, expect, it, vi } from 'vitest';
import { ActionRow } from './ActionRow';

const action = (patch: Partial<DeviceActionDto> = {}): DeviceActionDto =>
  ({
    key: 'unlock',
    name: { en: 'Unlock', de: 'Öffnen' },
    timeoutSeconds: 5,
    confirms: true,
    ...patch,
  }) as DeviceActionDto;
const guard = { text: { en: 'The door opens for real.', de: 'Die Tür geht wirklich auf.' } };

const show = (props: { action: DeviceActionDto; result?: DeviceActionRunDto; onRun?: () => unknown }) =>
  render(
    <ActionRow
      action={props.action}
      deviceName="Front door"
      isRunning={false}
      isBusy={false}
      result={props.result}
      onRun={props.onRun ?? vi.fn()}
    />,
  );
afterEach(cleanup);

it('runs an unguarded action at once, without a confirmation', async () => {
  const onRun = vi.fn();
  show({ action: action(), onRun });
  await userEvent.click(screen.getByRole('button', { name: 'Run' }));
  expect(onRun).toHaveBeenCalledWith({}, false);
});

it('asks first for a guarded action and sends the confirmation with the run', async () => {
  const onRun = vi.fn();
  show({ action: action({ guard }), onRun });
  await userEvent.click(screen.getByRole('button', { name: 'Run' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog).toHaveTextContent('Unlock “Front door”?');
  expect(dialog).toHaveTextContent('The door opens for real.');
  expect(onRun).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Unlock' }));
  expect(onRun).toHaveBeenCalledWith({}, true);
});

it('does not run a guarded action that was cancelled', async () => {
  const onRun = vi.fn();
  show({ action: action({ guard }), onRun });
  await userEvent.click(screen.getByRole('button', { name: 'Run' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
  expect(onRun).not.toHaveBeenCalled();
});

it('names the outcome and why the action did not work', () => {
  show({
    action: action(),
    result: { outcome: 'unreachable', reason: null, durationMs: 2500 } as DeviceActionRunDto,
  });
  expect(screen.getByRole('status')).toHaveTextContent('Unlock — the device could not be reached (2.5 s)');
});

const argument = (patch: Record<string, unknown>) =>
  ({ key: 'on', name: { en: 'On', de: 'An' }, type: 'boolean', required: true, default: null, ...patch }) as never;

it('sends the position of a switch that was not touched', async () => {
  const onRun = vi.fn();
  show({ action: action({ key: 'power', arguments: [argument({})] }), onRun });
  await userEvent.click(screen.getByRole('button', { name: 'Run' }));
  expect(onRun).toHaveBeenCalledWith({ on: false }, false);
});

it('says which required argument is missing and does not run', async () => {
  const onRun = vi.fn();
  show({
    action: action({
      key: 'dim',
      arguments: [argument({ key: 'level', name: { en: 'Level', de: 'Stufe' }, type: 'number' })],
    }),
    onRun,
  });
  await userEvent.click(screen.getByRole('button', { name: 'Run' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Fill this in: Level');
  expect(onRun).not.toHaveBeenCalled();
});

it('asks in German with the device first', async () => {
  act(() => useTranslationState.setState({ language: 'de' }));
  try {
    show({ action: action({ guard }) });
    await userEvent.click(screen.getByRole('button', { name: 'Ausführen' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('„Front door“: Öffnen?');
    expect(dialog).toHaveTextContent('Die Tür geht wirklich auf.');
  } finally {
    act(() => useTranslationState.setState({ language: 'en' }));
  }
});
