import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { DeviceFormContext } from '../DeviceFormContext';
import { SecretInput } from './SecretInput';

const PATH = 'connections.0.login.password';

afterEach(cleanup);

it('shows and hides what is typed with one toggle, which says what it does', async () => {
  const form = { issueAt: () => undefined, clearIssue: vi.fn() } as never;
  render(
    <DeviceFormContext value={form}>
      <SecretInput path={PATH} label="Password" value="s3cret" isStored={false} onChange={vi.fn()} />
    </DeviceFormContext>,
  );
  const input = document.querySelector(`[data-cy="device-field-${PATH}"]`);
  const toggle = document.querySelector(`[data-cy="device-field-${PATH}-toggle"]`) as HTMLElement;
  expect(input).toHaveAttribute('type', 'password');
  expect(toggle).toHaveAccessibleName('Show the value');
  expect(toggle).toHaveAttribute('aria-pressed', 'false');

  await userEvent.click(toggle);
  expect(input).toHaveAttribute('type', 'text');
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  // The name stays; the tooltip says what pressing it now does.
  expect(toggle).toHaveAccessibleName('Show the value');
  // Keyboard focus opens the tooltip at once (a hover waits for its delay).
  await userEvent.tab({ shift: true });
  await userEvent.tab();
  expect(toggle).toHaveFocus();
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Hide the value');
});
