import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RecoveryCodesDialog } from './RecoveryCodesDialog';

const state = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), download: vi.fn() }));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({ t: (key: string) => key }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));
vi.mock('../../../utils/download', () => ({ triggerDownload: state.download }));

const CODES = ['ABCDE-FGHJK', 'MNPQR-STUVW'];

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it('shows the codes and cannot be closed before the user confirms that they saved them', async () => {
  const onConfirmed = vi.fn();
  render(<RecoveryCodesDialog codes={CODES} onConfirmed={onConfirmed} />);

  expect(await screen.findByText('ABCDE-FGHJK')).toBeTruthy();
  expect(screen.getByText('MNPQR-STUVW')).toBeTruthy();
  const done = screen.getByRole('button', { name: 'codesDialog.done' });
  expect(done).toBeDisabled();

  await userEvent.keyboard('{Escape}');
  expect(onConfirmed).not.toHaveBeenCalled();
  expect(screen.getByText('ABCDE-FGHJK')).toBeTruthy();

  await userEvent.click(screen.getByRole('checkbox', { name: 'codesDialog.confirm' }));
  expect(done).toBeEnabled();
  await userEvent.click(done);
  expect(onConfirmed).toHaveBeenCalledOnce();
});

it('copies the codes and downloads them as a text file', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  render(<RecoveryCodesDialog codes={CODES} onConfirmed={vi.fn()} />);

  await userEvent.click(await screen.findByRole('button', { name: 'codesDialog.copy' }));
  expect(writeText).toHaveBeenCalledWith('ABCDE-FGHJK\nMNPQR-STUVW');
  await waitFor(() =>
    expect(state.success).toHaveBeenCalledWith({
      title: 'codesDialog.copied',
      description: 'codesDialog.copiedDescription',
    }),
  );

  await userEvent.click(screen.getByRole('button', { name: 'codesDialog.download' }));
  expect(state.download).toHaveBeenCalledWith(
    expect.stringContaining('ABCDE-FGHJK\nMNPQR-STUVW'),
    'codesDialog.downloadFileName',
    'text/plain',
  );
});
