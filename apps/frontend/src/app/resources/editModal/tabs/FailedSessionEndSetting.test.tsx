import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { FailedSessionEndAction, type Resource } from '@attraccess/react-query-client';
import { FailedSessionEndSetting } from './FailedSessionEndSetting';

const state = vi.hoisted(() => ({ ipads: [] as { id: number; name: string }[] }));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useResourceFailedSessionEndRule: (_: object, __: unknown, { enabled }: { enabled: boolean }) => ({
    data: enabled ? { ipads: state.ipads } : undefined,
  }),
}));

beforeEach(() => {
  state.ipads = [];
});

it('names and describes the setting', () => {
  render(<FailedSessionEndSetting formData={{}} setField={vi.fn()} />);
  const group = screen.getByRole('radiogroup', { name: 'When a device keeps a session from ending' });
  expect(group).toHaveAccessibleDescription(/^After the first failed try/);
});

it.each([
  ['End and start maintenance', 'The session ends and the machine goes into maintenance.'],
  ['End and request maintenance', 'The session ends and a maintenance request is filed.'],
  ['Keep the session running', 'People can try again as often as they like.'],
])('describes "%s"', (name, description) => {
  render(<FailedSessionEndSetting formData={{}} setField={vi.fn()} />);
  // The description of the whole setting follows it.
  expect(screen.getByRole('radio', { name })).toHaveAccessibleDescription(expect.stringContaining(description));
});

it('shows "Keep running" as fixed while an iPad must be locked first, and leaves the stored choice alone', async () => {
  state.ipads = [
    { id: 1, name: 'Laser iPad' },
    { id: 2, name: 'Door iPad' },
  ];
  const setField = vi.fn();
  const stored = { failedSessionEndAction: FailedSessionEndAction.START_MAINTENANCE };
  const setting = () => (
    <FailedSessionEndSetting formData={stored} setField={setField} resource={{ id: 5 } as Resource} />
  );
  const view = render(setting());
  expect(screen.getByRole('radio', { name: 'Keep the session running' })).toBeChecked();
  for (const radio of screen.getAllByRole('radio')) expect(radio).toBeDisabled();
  expect(screen.getByText(/lock Laser iPad and Door iPad when a session stops/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('radio', { name: 'End and request maintenance' }));
  expect(setField).not.toHaveBeenCalled();

  state.ipads = [];
  view.rerender(setting());
  expect(screen.getByRole('radio', { name: 'End and start maintenance' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'End and start maintenance' })).toBeEnabled();
});
