import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CopyInstanceIdButton } from './CopyInstanceIdButton';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('../toastProvider', () => ({ useToastMessage: () => toast }));

const setClipboard = (clipboard: unknown) =>
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
const press = async () => {
  const user = userEvent.setup();
  return (clipboard: unknown) => {
    // After setup(), which installs a clipboard of its own.
    setClipboard(clipboard);
    return user.click(screen.getByRole('button', { name: 'Copy Instance ID' }));
  };
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  setClipboard(undefined);
  Reflect.deleteProperty(document, 'execCommand');
});

it('copies the Instance ID', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  render(<CopyInstanceIdButton instanceId="inst-1" />);
  await (
    await press()
  )({ writeText });
  expect(writeText).toHaveBeenCalledWith('inst-1');
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith({ title: 'Instance ID copied' }));
});

it('copies over plain http, where the browser has no clipboard API', async () => {
  let copied = '';
  document.execCommand = vi.fn(() => {
    copied = (document.activeElement as HTMLTextAreaElement).value;
    return true;
  });
  render(<CopyInstanceIdButton instanceId="inst-1" />);
  await (
    await press()
  )(undefined);
  await waitFor(() => expect(toast.success).toHaveBeenCalled());
  expect(copied).toBe('inst-1');
  expect(document.querySelector('textarea')).toBeNull();
});

it('says so when copying does not work', async () => {
  document.execCommand = vi.fn(() => false);
  render(<CopyInstanceIdButton instanceId="inst-1" />);
  await (
    await press()
  )(undefined);
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith({ title: 'Could not copy', description: 'Your Instance ID: inst-1' }),
  );
  expect(toast.success).not.toHaveBeenCalled();
});

it('says the outcome beside the button where a toast would cover others', async () => {
  const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
  render(<CopyInstanceIdButton instanceId="inst-1" showsResultInline />);
  const pressWith = await press();
  await pressWith(clipboard);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Instance ID copied'));
  document.execCommand = vi.fn(() => false);
  await pressWith(undefined);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Could not copy'));
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
});
