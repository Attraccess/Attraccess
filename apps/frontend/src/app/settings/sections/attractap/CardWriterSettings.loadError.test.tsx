import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@attraccess/react-query-client';
import * as sdk from '@attraccess/react-query-client/sdk';
import { sdkResult } from '../../../../test-utils/sdk-mock';
import { CardWriterSettings } from './CardWriterSettings';

vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn(), apiError: vi.fn() }),
}));

const failWith = (status: number, body: unknown = { statusCode: status, message: 'nope' }) =>
  vi
    .mocked(sdk.getCardWriterSettings)
    .mockImplementation(
      () =>
        Promise.reject(
          new ApiError(
            { method: 'GET', url: '/api/attractap/card-writer-settings' },
            { body, ok: false, status, statusText: '', url: '/api/attractap/card-writer-settings' },
            'failed',
          ),
        ) as never,
    );

function show() {
  // No retries: the loop this guards against needs none, and every request then counts.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CardWriterSettings />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const settingsRequests = () => vi.mocked(sdk.getCardWriterSettings).mock.calls.length;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(sdk.getReaders).mockImplementation(() => Promise.resolve(sdkResult([])) as never);
});
afterEach(cleanup);

// ATT-1534: the form mounted the UID-only field on a failed settings query. Its own read of the query asked again on
// mount, which put the query back to loading, unmounted the form, failed, and so on: hundreds of requests a second.
describe('CardWriterSettings when the settings cannot be loaded', () => {
  it.each([
    ['a server error', 500],
    ['a 403 that is not about the license', 403],
  ])('shows the error after %s, without the form, and asks only once', async (_, status) => {
    failWith(status);
    show();

    expect(await screen.findByText('The RFID card enrollment settings could not be loaded.')).toBeInTheDocument();
    // Give a loop the time to show itself.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(settingsRequests()).toBe(1);
    expect(screen.queryByTestId('card-writer-mode')).toBeNull();
    expect(screen.queryByTestId('uid-only-cards-setting')).toBeNull();
  });

  it('asks again only when the retry button is pressed', async () => {
    failWith(500);
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(settingsRequests()).toBe(2));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(settingsRequests()).toBe(2);
    expect(screen.getByText('The RFID card enrollment settings could not be loaded.')).toBeInTheDocument();
  });

  it('explains a license refusal instead of the generic error', async () => {
    failWith(403, { statusCode: 403, code: 'LICENSE_MODULE_MISSING', modules: ['attractap'], usageLimits: [] });
    const view = show();
    await waitFor(() =>
      expect(view.container.querySelector('[data-cy="attractap-settings-not-licensed"]')).toBeInTheDocument(),
    );
    expect(screen.queryByText('The RFID card enrollment settings could not be loaded.')).toBeNull();
    expect(settingsRequests()).toBe(1);
  });

  it('shows the form, with the UID-only field, once the settings load', async () => {
    vi.mocked(sdk.getCardWriterSettings).mockImplementation(
      () => Promise.resolve(sdkResult({ mode: 'all', readerIds: [], allowUidOnlyCards: false })) as never,
    );
    show();
    expect(await screen.findByTestId('uid-only-cards-setting')).toBeInTheDocument();
    expect(screen.getByTestId('card-writer-mode')).toBeInTheDocument();
    expect(settingsRequests()).toBe(1);
  });
});
