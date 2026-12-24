import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { FailedSessionEndSetting } from './FailedSessionEndSetting';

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
