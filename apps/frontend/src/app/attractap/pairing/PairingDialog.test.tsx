import '@testing-library/jest-dom/vitest';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PairingDialog, PairingDialogProps } from './PairingDialog';

type Pairing = Record<string, unknown>;

const waiting = (overrides: Pairing = {}): Pairing => ({
  id: 'p1',
  state: 'waiting',
  kind: 'touch',
  firmware: { name: 'attractap', variant: 'touch', version: '1.2.3' },
  targetReaderId: null,
  mode: null,
  createdAt: '2026-10-30T07:00:00.000Z',
  expiresAt: '2026-10-30T07:10:00.000Z',
  failureReason: null,
  ...overrides,
});

const lite = (round: number, pattern?: string[]): Pairing =>
  waiting({
    kind: 'lite',
    round,
    pattern: pattern ?? ['red', 'green', 'blue', 'yellow', 'white', 'magenta', 'red', 'blue'],
  });

const mocks = vi.hoisted(() => ({
  pairing: { current: undefined as unknown },
  pairings: { current: [] as unknown[] },
  refetchResult: { current: undefined as unknown },
  refetch: vi.fn(),
  approve: vi.fn(),
  cancel: vi.fn(),
  approveOptions: { current: undefined as undefined | Record<string, (value: unknown) => unknown> },
  resolve: vi.fn(),
  resolveOptions: { current: undefined as undefined | Record<string, (value: unknown) => unknown> },
  toast: { success: vi.fn(), error: vi.fn() },
  scanner: {
    current: undefined as
      undefined | { isOpen: boolean; findProblem: (raw: string) => string | null; onScan: (raw: string) => void },
  },
  pairingOptions: { current: undefined as unknown },
  invalidateQueries: vi.fn(() => Promise.resolve()),
  readers: { current: [] as unknown[] },
  readersToPair: { current: [] as unknown[] },
  selects: [] as Array<{ items: Array<{ key: string; label: string }>; onChange?: (key: string) => void }>,
}));

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useGetPairing: (_params: unknown, _key: unknown, options: unknown) => {
    mocks.pairingOptions.current = options;
    return { data: mocks.pairing.current, isError: false, refetch: mocks.refetch };
  },
  useGetPairings: () => ({ data: mocks.pairings.current }),
  useGetReaders: () => ({ data: mocks.readers.current }),
  useGetReadersToPair: () => ({ data: mocks.readersToPair.current }),
  useApprovePairing: (_mutationKey: unknown, options: Record<string, (value: unknown) => unknown>) => {
    mocks.approveOptions.current = options;
    return { mutate: mocks.approve, isPending: false };
  },
  useCancelPairing: () => ({ mutate: mocks.cancel, isPending: false }),
  useResolvePairing: (_mutationKey: unknown, options: Record<string, (value: unknown) => unknown>) => {
    mocks.resolveOptions.current = options;
    return { mutate: mocks.resolve, isPending: false };
  },
  useGetReadersKey: 'readers',
  useGetReadersToPairKey: 'readers-to-pair',
  useGetReaderByIdKey: 'reader-by-id',
  useGetReaderCredentialHistoryKey: 'history',
  useGetPairingsKey: 'pairings',
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => {
  const en = (await import('./en.json')).default;
  const t = (key: string, vars?: Record<string, unknown>) => {
    const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);
    if (typeof value !== 'string') return key;
    return value.replace(/{{(\w+)}}/g, (_, name: string) => String(vars?.[name] ?? ''));
  };
  return {
    ...(await importOriginal<object>()),
    useTranslations: () => ({ t }),
    useDateTimeFormatter: () => (value: string) => `at ${value}`,
    AlertStatusIcon: () => null,
    QrScannerModal: (props: NonNullable<typeof mocks.scanner.current>) => {
      mocks.scanner.current = props;
      return null;
    },
    StandardModal: ({ children, isOpen }: { children: () => React.ReactNode; isOpen: boolean }) =>
      isOpen ? <div>{children()}</div> : null,
  };
});
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => mocks.toast }));
vi.mock('../../../components/select', () => ({
  Select: (props: (typeof mocks.selects)[number]) => {
    mocks.selects.push(props);
    return null;
  },
}));

function setSecureContext(value: boolean) {
  Object.defineProperty(window, 'isSecureContext', { value, configurable: true });
}

function open(props: Partial<PairingDialogProps> = {}) {
  const onClose = vi.fn();
  const onPaired = vi.fn();
  render(<PairingDialog isOpen onClose={onClose} onPaired={onPaired} {...props} />);
  return { onClose, onPaired };
}

const approveButton = () => screen.getByRole('button', { name: 'Approve' });
const codeInput = () => screen.getByRole('textbox', { name: /code on the Attractap/i });
const type = (text: string) => fireEvent.change(codeInput(), { target: { value: text } });
const paste = (text: string) => fireEvent.paste(codeInput(), { clipboardData: { getData: () => text } });
const codeBoxes = () => document.querySelectorAll('[data-slot="input-otp-slot"]');
const apiError = (status: number, body: Record<string, unknown>) => Object.assign(new Error('x'), { status, body });

describe('PairingDialog', () => {
  beforeEach(() => {
    setSecureContext(true);
    mocks.pairing.current = waiting();
    mocks.pairings.current = [];
    mocks.readers.current = [{ id: 7, name: 'Door', pairingState: 'paired' }];
    mocks.readersToPair.current = [{ id: 9, name: 'Removed reader', pairingState: 'revoked' }];
    mocks.invalidateQueries.mockClear();
    mocks.selects.length = 0;
    mocks.refetchResult.current = undefined;
    mocks.refetch
      .mockReset()
      .mockImplementation(async () => ({ data: mocks.refetchResult.current ?? mocks.pairing.current }));
    for (const fn of [mocks.approve, mocks.cancel, mocks.resolve, mocks.toast.success, mocks.toast.error])
      fn.mockClear();
  });
  afterEach(() => setSecureContext(true));

  describe('cancel', () => {
    it('ends the waiting request on the server before closing', async () => {
      const { onClose } = open({ pairingId: 'p1' });
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(mocks.cancel).toHaveBeenCalledWith({ path: { pairingId: 'p1' } });
      expect(onClose).toHaveBeenCalled();
    });

    it('only closes while no request is known yet', async () => {
      mocks.pairing.current = undefined;
      const { onClose } = open({});
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(mocks.cancel).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });

    it('does not cancel an approval that is already on its way', async () => {
      const { onClose } = open({ pairingId: 'p1' });
      paste('k7p 3xq');
      await userEvent.click(approveButton());
      expect(mocks.approve).toHaveBeenCalledTimes(1);
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(mocks.cancel).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  describe('secure context', () => {
    it('offers the camera and no warning on a secure page', () => {
      open({ pairingId: 'p1' });
      expect(screen.getByRole('button', { name: /scan/i })).toBeInTheDocument();
      expect(document.querySelector('[data-cy="attractap-pairing-insecure-warning"]')).toBeNull();
    });

    it('warns on plain HTTP, hides the camera, and still lets the admin approve', () => {
      setSecureContext(false);
      open({ pairingId: 'p1' });
      expect(document.querySelector('[data-cy="attractap-pairing-insecure-warning"]')).not.toBeNull();
      expect(screen.queryByRole('button', { name: /scan/i })).toBeNull();
      paste('k7p 3xq');
      expect(approveButton()).toBeEnabled();
    });

    it('fills the code from a scanned link', () => {
      open({ pairingId: 'p1' });
      expect(mocks.scanner.current?.isOpen).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: /scan/i }));
      expect(mocks.scanner.current?.isOpen).toBe(true);
      expect(mocks.scanner.current?.findProblem('https://att.example/resources')).toBe('Not an Attractap code');
      const link = 'https://att.example/?enroll=K7P3XQ';
      expect(mocks.scanner.current?.findProblem(link)).toBeNull();
      act(() => mocks.scanner.current?.onScan(link));
      expect(document.querySelector('[data-cy="attractap-pairing-code-input"]')).toHaveValue('K7P3XQ');
    });
  });

  describe('code step (touch)', () => {
    it('needs a valid code and accepts any case', async () => {
      open({ pairingId: 'p1' });
      expect(approveButton()).toBeDisabled();
      type('k7p');
      expect(approveButton()).toBeDisabled();
      type('k7p3xq');
      expect(approveButton()).toBeEnabled();
      await userEvent.click(approveButton());
      expect(mocks.approve).toHaveBeenCalledWith({ path: { pairingId: 'p1' }, body: { mode: 'new', code: 'K7P3XQ' } });
    });

    it('shows six boxes as 3 + 3 and turns typed letters to upper case', () => {
      open({ pairingId: 'p1' });
      expect(codeBoxes()).toHaveLength(6);
      expect(document.querySelectorAll('[data-slot="input-otp-group"]')).toHaveLength(2);
      type('k7p3xq');
      expect(codeInput()).toHaveValue('K7P3XQ');
      expect(Array.from(codeBoxes()).map((box) => box.textContent)).toEqual(['K', '7', 'P', '3', 'X', 'Q']);
    });

    it.each(['0', '1', 'I', 'L', 'O', 'i', 'l', 'o', '-', '!'])('rejects %j as you type', (char) => {
      open({ pairingId: 'p1' });
      type('K7P');
      type(`K7P${char}`);
      expect(codeInput()).toHaveValue('K7P');
    });

    it.each(['K7P-3XQ', 'k7p3xq', ' K7P 3XQ '])('fills all boxes when %j is pasted', (pasted) => {
      open({ pairingId: 'p1' });
      paste(pasted);
      expect(codeInput()).toHaveValue('K7P3XQ');
      expect(approveButton()).toBeEnabled();
    });

    it('replaces a full code with a pasted one, and keeps it when the pasted code is not valid', () => {
      open({ pairingId: 'p1' });
      type('K7P3XQ');
      paste('mnp-4rs');
      expect(codeInput()).toHaveValue('MNP4RS');
      paste('MNP-4R0');
      expect(codeInput()).toHaveValue('MNP4RS');
    });

    it('asks whether the reader is new or takes over one, and offers the name only for a new reader', () => {
      open({ pairingId: 'p1' });
      expect(screen.getByText('What is this Attractap?')).toBeInTheDocument();
      expect(document.querySelector('[data-cy="attractap-pairing-name"]')).not.toBeNull();
    });

    it('sends the name of a new reader', async () => {
      open({ pairingId: 'p1' });
      await userEvent.type(document.querySelector('[data-cy="attractap-pairing-name"]') as HTMLElement, ' Laser ');
      type('K7P3XQ');
      await userEvent.click(approveButton());
      expect(mocks.approve).toHaveBeenCalledWith({
        path: { pairingId: 'p1' },
        body: { mode: 'new', name: 'Laser', code: 'K7P3XQ' },
      });
    });

    it('takes over the preset reader', async () => {
      mocks.pairings.current = [];
      open({ presetCode: 'K7P-3XQ', presetTargetReaderId: 7 });
      expect(mocks.resolve).toHaveBeenCalledWith({ body: { code: 'K7P3XQ' } });
      act(() => mocks.resolveOptions.current?.onSuccess?.(waiting()));
      expect(screen.getByText(/Attractap found for code K7P-3XQ/)).toBeInTheDocument();
      await userEvent.click(approveButton());
      expect(mocks.approve).toHaveBeenCalledWith({
        path: { pairingId: 'p1' },
        body: { mode: 'takeover', targetReaderId: 7, code: 'K7P3XQ' },
      });
    });

    it('on success shows a toast and hands over the paired reader', async () => {
      const { onPaired } = open({ pairingId: 'p1' });
      await act(async () => {
        await mocks.approveOptions.current?.onSuccess?.(waiting({ state: 'completed', targetReaderId: 9 }));
      });
      expect(mocks.toast.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'Attractap paired' }));
      expect(onPaired).toHaveBeenCalledWith(9);
    });

    it('refreshes both reader lists after pairing', async () => {
      open({ pairingId: 'p1' });
      await act(async () => {
        await mocks.approveOptions.current?.onSuccess?.(waiting({ state: 'completed', targetReaderId: 9 }));
      });
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['readers'] });
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['readers-to-pair'] });
    });

    it('says the reader was paired again when it took over a record', async () => {
      open({ pairingId: 'p1', presetTargetReaderId: 9 });
      await act(async () => {
        await mocks.approveOptions.current?.onSuccess?.(waiting({ state: 'completed', targetReaderId: 9 }));
      });
      expect(mocks.toast.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'Attractap paired again' }));
    });
  });

  describe('errors', () => {
    it('says a wrong code is wrong', () => {
      open({ pairingId: 'p1' });
      type('K7P3XQ');
      act(() => mocks.approveOptions.current?.onError?.(apiError(404, { message: 'PairingCodeNotFound' })));
      expect(screen.getByText(/does not match the Attractap/)).toBeInTheDocument();
    });

    it('shows Too many attempts with the wait time', () => {
      open({ pairingId: 'p1' });
      act(() =>
        mocks.approveOptions.current?.onError?.(
          apiError(429, { message: 'EnrollmentRateLimited', retryAfterSeconds: 42 }),
        ),
      );
      expect(screen.getByText('Too many attempts. Try again in 42 seconds.')).toBeInTheDocument();
    });

    it('shows Too many attempts without a wait time', () => {
      open({ pairingId: 'p1' });
      act(() => mocks.approveOptions.current?.onError?.(apiError(429, { message: 'EnrollmentRateLimited' })));
      expect(screen.getByText('Too many attempts. Wait a moment and try again.')).toBeInTheDocument();
    });

    it('explains an unknown code and an ambiguous code when looking up', () => {
      open({ presetCode: 'K7P3XQ' });
      act(() => mocks.resolveOptions.current?.onError?.(apiError(404, { message: 'PairingCodeNotFound' })));
      expect(screen.getByText(/No waiting Attractap shows this code/)).toBeInTheDocument();
      act(() => mocks.resolveOptions.current?.onError?.(apiError(409, { message: 'PairingCodeAmbiguous' })));
      expect(screen.getByText(/Two Attractaps show this code/)).toBeInTheDocument();
    });

    it('explains why a request ended', () => {
      mocks.pairing.current = waiting({ state: 'failed', failureReason: 'cancelled-at-reader' });
      open({ pairingId: 'p1' });
      expect(screen.getByText('It was cancelled at the Attractap.')).toBeInTheDocument();
      expect(approveButton).toThrow();
    });
  });

  it('asks for the code of a BLE bridge, which has no colour ring', () => {
    mocks.pairing.current = { ...lite(3), firmware: { name: 'attractap_bridge', variant: 'gl_s10', version: '2.8.0' } };
    open({ pairingId: 'p1' });
    expect(document.querySelector('[data-cy="attractap-pairing-pattern"]')).toBeNull();
    expect(document.querySelector('[data-cy="attractap-pairing-code-input"]')).not.toBeNull();
    expect(
      screen.getByText("Enter the code the bridge's setup page shows on its Server tab right now."),
    ).toBeInTheDocument();
    expect(screen.getByText('Code on the setup page')).toBeInTheDocument();
    // The setup page shows the code as text only: no QR code to scan.
    expect(document.querySelector('[data-cy="attractap-pairing-scan"]')).toBeNull();
  });

  describe('Lite pattern step', () => {
    beforeEach(() => {
      mocks.pairing.current = lite(3);
    });

    it('shows the ring in order with written colour names and marks segment 1', () => {
      open({ pairingId: 'p1' });
      const items = Array.from(document.querySelectorAll('[data-cy="attractap-pairing-pattern"] li')).map((li) =>
        li.textContent?.trim(),
      );
      expect(items).toHaveLength(8);
      expect(items[0]).toContain('1 (start)');
      expect(items.map((text) => text?.replace(/^.*?(Red|Green|Blue|Yellow|White|Magenta)$/, '$1'))).toEqual([
        'Red',
        'Green',
        'Blue',
        'Yellow',
        'White',
        'Magenta',
        'Red',
        'Blue',
      ]);
      expect(document.querySelector('[data-cy="attractap-pairing-code-input"]')).toBeNull();
    });

    it('updates live when the pattern rotates', () => {
      const { rerender } = render(<PairingDialog isOpen pairingId="p1" onClose={vi.fn()} />);
      mocks.pairing.current = lite(4, ['white', 'white', 'white', 'white', 'white', 'white', 'white', 'white']);
      rerender(<PairingDialog isOpen pairingId="p1" onClose={vi.fn()} />);
      expect(screen.getAllByText('White')).toHaveLength(8);
    });

    it('approves with the round it just re-read', async () => {
      open({ pairingId: 'p1' });
      await userEvent.click(approveButton());
      expect(mocks.refetch).toHaveBeenCalled();
      expect(mocks.approve).toHaveBeenCalledWith({ path: { pairingId: 'p1' }, body: { mode: 'new', round: 3 } });
    });

    it('does not approve a pattern that rotated after the admin looked at it', async () => {
      open({ pairingId: 'p1' });
      mocks.refetchResult.current = lite(4);
      await userEvent.click(approveButton());
      expect(mocks.approve).not.toHaveBeenCalled();
      expect(screen.getByText(/colours changed while you were checking/)).toBeInTheDocument();
    });

    it('sends only one request on a double click', async () => {
      open({ pairingId: 'p1' });
      const button = approveButton();
      await act(async () => {
        fireEvent.click(button);
        fireEvent.click(button);
      });
      expect(mocks.approve).toHaveBeenCalledTimes(1);
    });

    it('shows the reason and re-reads when the server calls the round stale', async () => {
      open({ pairingId: 'p1' });
      await userEvent.click(approveButton());
      mocks.refetch.mockClear();
      await act(async () => mocks.approveOptions.current?.onError?.(apiError(409, { message: 'PairingRoundStale' })));
      expect(screen.getByText(/The colours changed/)).toBeInTheDocument();
      expect(mocks.refetch).toHaveBeenCalled();
      // The next approval is possible again after a stale answer.
      await userEvent.click(approveButton());
      expect(mocks.approve).toHaveBeenCalledTimes(2);
    });

    it('lists waiting Lite readers when a record is taken over and no code is known', async () => {
      mocks.pairing.current = undefined;
      mocks.pairings.current = [lite(1)];
      open({ presetTargetReaderId: 7 });
      expect(document.querySelector('[data-cy="attractap-pairing-lite-list"]')).not.toBeNull();
      // Each waiting Lite reader is told apart by when it started waiting.
      expect(
        screen.getByRole('button', { name: 'Attractap Lite waiting since at 2026-10-30T07:00:00.000Z' }),
      ).toBeInTheDocument();
      mocks.pairing.current = lite(1);
      await userEvent.click(document.querySelector('[data-cy="attractap-pairing-pick-p1"]') as HTMLElement);
      await userEvent.click(approveButton());
      expect(mocks.approve).toHaveBeenCalledWith({
        path: { pairingId: 'p1' },
        body: { mode: 'takeover', targetReaderId: 7, round: 1 },
      });
    });
  });

  describe('Lite list', () => {
    it('mentions Lite readers only when some are listed', () => {
      mocks.pairing.current = undefined;
      open({ presetTargetReaderId: 7 });
      expect(screen.getByText('Enter the code shown on the Attractap.')).toBeInTheDocument();
      expect(screen.queryByText(/For an Attractap Lite/)).toBeNull();
    });

    it('goes back to the list after a Lite reader was picked', async () => {
      mocks.pairing.current = undefined;
      mocks.pairings.current = [lite(1), { ...lite(1), id: 'p2', createdAt: '2026-10-30T07:05:00.000Z' }];
      open({ presetTargetReaderId: 7 });
      mocks.pairing.current = lite(1);
      await userEvent.click(document.querySelector('[data-cy="attractap-pairing-pick-p1"]') as HTMLElement);
      expect(document.querySelector('[data-cy="attractap-pairing-lite-list"]')).toBeNull();
      mocks.pairing.current = undefined;
      await userEvent.click(screen.getByRole('button', { name: 'Choose another Attractap' }));
      expect(document.querySelector('[data-cy="attractap-pairing-lite-list"]')).not.toBeNull();
      expect(document.querySelector('[data-cy="attractap-pairing-pick-p2"]')).not.toBeNull();
    });
  });

  describe('entry points', () => {
    it('looks up the reader of a ?enroll code right away', () => {
      mocks.pairing.current = undefined;
      open({ presetCode: 'k7p3xq' });
      expect(mocks.resolve).toHaveBeenCalledTimes(1);
      expect(mocks.resolve).toHaveBeenCalledWith({ body: { code: 'K7P3XQ' } });
    });

    it('neither shows nor looks up a ?enroll code that is not a valid code', () => {
      mocks.pairing.current = undefined;
      open({ presetCode: 'K7P3XQ9Z' });
      expect(mocks.resolve).not.toHaveBeenCalled();
      expect(codeInput()).toHaveValue('');
    });

    it('marks an approval from the web flasher', async () => {
      mocks.pairing.current = undefined;
      open({ presetCode: 'K7P-3XQ', via: 'flasher' });
      mocks.pairing.current = waiting();
      act(() => mocks.resolveOptions.current?.onSuccess?.(waiting()));
      await userEvent.click(approveButton());
      expect(mocks.approve).toHaveBeenCalledWith({
        path: { pairingId: 'p1' },
        body: { mode: 'new', code: 'K7P3XQ', via: 'flasher' },
      });
    });
  });
  describe('server answers', () => {
    const cases: Array<[number, string, RegExp]> = [
      [409, 'PairingFailed', /because of an error on the server/],
      [409, 'PairingReaderGone', /disconnected before pairing finished. It will show a new code/],
      [409, 'PairingKeyInUse', /already paired with another record/],
      [409, 'PairingNotWaiting', /no longer waiting/],
      [404, 'Reader not found', /to take over no longer exists/],
      [400, 'targetReaderId is required', /Choose which Attractap this one takes over/],
    ];
    it.each(cases)('explains %i %s in its own words', (status, message, text) => {
      open({ pairingId: 'p1' });
      act(() => mocks.approveOptions.current?.onError?.(apiError(status, { message })));
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(screen.queryByText(/could not be paired:/)).toBeNull();
    });

    it('keeps the server message for anything it does not know', () => {
      open({ pairingId: 'p1' });
      act(() => mocks.approveOptions.current?.onError?.(apiError(400, { message: 'name too long' })));
      expect(screen.getByText('The Attractap could not be paired: name too long')).toBeInTheDocument();
    });

    it('re-reads an ended request and lets the result explain it instead of the error', async () => {
      const { rerender } = render(<PairingDialog isOpen pairingId="p1" onClose={vi.fn()} />);
      mocks.refetch.mockClear();
      await act(async () => mocks.approveOptions.current?.onError?.(apiError(409, { message: 'PairingReaderGone' })));
      expect(mocks.refetch).toHaveBeenCalled();
      mocks.pairing.current = waiting({ state: 'failed', failureReason: 'reader-disconnected' });
      rerender(<PairingDialog isOpen pairingId="p1" onClose={vi.fn()} />);
      expect(
        screen.getByText('Pairing failed. The Attractap starts over with a new code by itself.'),
      ).toBeInTheDocument();
      expect(screen.getByText('The Attractap disconnected before pairing finished.')).toBeInTheDocument();
      expect(document.querySelector('[data-cy="attractap-pairing-error"]')).toBeNull();
    });
  });

  describe('waiting after too many attempts', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('counts down, keeps the wait while typing, and blocks approving until it is over', async () => {
      open({ pairingId: 'p1' });
      type('K7P3XQ');
      act(() =>
        mocks.approveOptions.current?.onError?.(
          apiError(429, { message: 'EnrollmentRateLimited', retryAfterSeconds: 3 }),
        ),
      );
      expect(screen.getByText('Too many attempts. Try again in 3 seconds.')).toBeInTheDocument();
      expect(approveButton()).toBeDisabled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(screen.getByText('Too many attempts. Try again in 2 seconds.')).toBeInTheDocument();
      type('K7P3XR');
      expect(screen.getByText('Too many attempts. Try again in 2 seconds.')).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });
      expect(screen.queryByText(/Too many attempts/)).toBeNull();
      expect(approveButton()).toBeEnabled();
    });

    it('also blocks looking a code up', async () => {
      mocks.pairing.current = undefined;
      open({});
      type('K7P3XQ');
      act(() =>
        mocks.resolveOptions.current?.onError?.(
          apiError(429, { message: 'EnrollmentRateLimited', retryAfterSeconds: 5 }),
        ),
      );
      expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
    });
  });

  describe('a code that went stale', () => {
    it('asks for the current code again after a found code was rejected', async () => {
      open({ presetCode: 'K7P-3XQ' });
      act(() => mocks.resolveOptions.current?.onSuccess?.(waiting()));
      expect(document.querySelector('[data-cy="attractap-pairing-code-input"]')).toBeNull();
      await userEvent.click(approveButton());
      act(() => mocks.approveOptions.current?.onError?.(apiError(404, { message: 'PairingCodeNotFound' })));

      expect(screen.getByText(/does not match the Attractap/)).toBeInTheDocument();
      expect(document.querySelector('[data-cy="attractap-pairing-code-input"]')).toHaveValue('');
      expect(approveButton()).toBeDisabled();
      type('mnp4rs');
      await userEvent.click(approveButton());
      expect(mocks.approve).toHaveBeenLastCalledWith({
        path: { pairingId: 'p1' },
        body: { mode: 'new', code: 'MNP4RS' },
      });
    });

    it('follows the code the web flasher reads while the admin has not typed one', async () => {
      const props = { isOpen: true, presetCode: 'K7P-3XQ', via: 'flasher' as const, onClose: vi.fn() };
      const { rerender } = render(<PairingDialog {...props} />);
      act(() => mocks.resolveOptions.current?.onSuccess?.(waiting()));
      rerender(<PairingDialog {...props} presetCode="MNP-4RS" />);
      expect(screen.getByText(/Attractap found for code MNP-4RS/)).toBeInTheDocument();
      await userEvent.click(approveButton());
      expect(mocks.approve).toHaveBeenLastCalledWith({
        path: { pairingId: 'p1' },
        body: { mode: 'new', code: 'MNP4RS', via: 'flasher' },
      });
      expect(mocks.resolve).toHaveBeenCalledTimes(1);
    });

    it('fills in the newer flasher code after a rejection, but never overwrites a typed code', () => {
      const props = { isOpen: true, presetCode: 'K7P-3XQ', via: 'flasher' as const, onClose: vi.fn() };
      const { rerender } = render(<PairingDialog {...props} />);
      act(() => mocks.resolveOptions.current?.onSuccess?.(waiting()));
      act(() => mocks.approveOptions.current?.onError?.(apiError(404, { message: 'PairingCodeNotFound' })));
      rerender(<PairingDialog {...props} presetCode="MNP-4RS" />);
      const input = () => document.querySelector('[data-cy="attractap-pairing-code-input"]');
      expect(input()).toHaveValue('MNP4RS');
      type('ABCDEF');
      rerender(<PairingDialog {...props} presetCode="XYZ-234" />);
      expect(input()).toHaveValue('ABCDEF');
    });
  });

  describe('Enter key', () => {
    it('looks the reader up when its code is needed, once even when pressed twice', async () => {
      mocks.pairing.current = undefined;
      open({});
      const input = screen.getByRole('textbox', { name: /code on the Attractap/i });
      await userEvent.type(input, 'k7p3xq{enter}{enter}');
      expect(mocks.resolve).toHaveBeenCalledTimes(1);
      expect(mocks.resolve).toHaveBeenCalledWith({ body: { code: 'K7P3XQ' } });
    });

    it('approves when the reader is known', async () => {
      open({ pairingId: 'p1' });
      await userEvent.type(screen.getByRole('textbox', { name: /code on the Attractap/i }), 'K7P3XQ{enter}');
      expect(mocks.approve).toHaveBeenCalledWith({ path: { pairingId: 'p1' }, body: { mode: 'new', code: 'K7P3XQ' } });
    });

    it('does nothing without a valid code', async () => {
      open({ pairingId: 'p1' });
      await userEvent.type(screen.getByRole('textbox', { name: /code on the Attractap/i }), 'K7P{enter}');
      expect(mocks.approve).not.toHaveBeenCalled();
    });
  });

  describe('takeover picker', () => {
    const pickerLabels = () => {
      act(() => mocks.selects[0]?.onChange?.('takeover'));
      return mocks.selects.at(-1)?.items.map((item) => item.label);
    };

    it('offers every reader, also one whose pairing was removed', () => {
      open({ pairingId: 'p1' });
      expect(pickerLabels()).toEqual(['Door', 'Removed reader']);
    });

    it('lists a reader that is in both lists (just paired) once, as the paired entry', () => {
      mocks.readers.current = [
        { id: 7, name: 'Door', pairingState: 'paired' },
        { id: 9, name: 'Removed reader (paired)', pairingState: 'paired' },
      ];
      open({ pairingId: 'p1' });
      expect(pickerLabels()).toEqual(['Door', 'Removed reader (paired)']);
    });

    it('disables the takeover with a reason while there is no reader record to take over', () => {
      mocks.readers.current = [];
      mocks.readersToPair.current = [];
      open({ pairingId: 'p1' });
      const modeSelect = mocks.selects.at(-1) as unknown as {
        disabledKeys: string[];
        items: Array<{ key: string; description?: string }>;
      };
      expect(modeSelect.disabledKeys).toEqual(['takeover']);
      expect(modeSelect.items.find((item) => item.key === 'takeover')?.description).toBe(
        'There is no Attractap yet that it could take over.',
      );
    });

    it('offers the takeover once a reader record exists', () => {
      open({ pairingId: 'p1' });
      const modeSelect = mocks.selects.at(-1) as unknown as {
        disabledKeys: string[];
        items: Array<{ key: string; description?: string }>;
      };
      expect(modeSelect.disabledKeys).toEqual([]);
      expect(modeSelect.items.every((item) => item.description === undefined)).toBe(true);
    });

    it('names a preset target that is only in the list of readers to pair', () => {
      mocks.pairings.current = [];
      open({ presetTargetReaderId: 9 });
      expect(screen.getByText('This Attractap takes over Removed reader.')).toBeInTheDocument();
    });
  });
});
