import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as sdk from '@attraccess/react-query-client/sdk';
import { sdkResult } from '../../../test-utils/sdk-mock';
import { RecentlyUsedWidget } from './RecentlyUsedWidget';

// The widget with the real start flow of the resource page: only the API answers are stubbed (ATT-1292).
vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);
vi.mock('../../../utils/live-updates', () => ({ useLiveUpdates: () => undefined }));
vi.mock('../../../hooks/useNetworkRestriction', () => ({
  useNetworkRestriction: () => ({ isRestricted: () => false }),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), apiError: vi.fn(), error: vi.fn() }));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => toast }));

const listed = (canStart: boolean) =>
  sdkResult([
    {
      resource: { id: 1, name: 'Lathe', type: 'machine' },
      lastUsedAt: '2026-12-19T09:00:00.000Z',
      canStart,
      inUseByMe: false,
    },
  ]);
const lathe = (fields: Record<string, unknown> = {}) =>
  sdkResult({ id: 1, name: 'Lathe', type: 'machine', supervisionMode: 'introduction_required', ...fields });

let client: QueryClient;
function renderWidget() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RecentlyUsedWidget size="medium" isPreview={false} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  Object.values(toast).forEach((fn) => fn.mockReset());
  vi.mocked(sdk.getRecentlyUsedResources).mockResolvedValue(listed(true) as never);
  vi.mocked(sdk.getOneResourceById).mockResolvedValue(lathe() as never);
  vi.mocked(sdk.resourceUsageStartReadiness).mockResolvedValue(sdkResult({ ready: true, reasons: [] }) as never);
  vi.mocked(sdk.resourceFormsGetRequirements).mockResolvedValue(sdkResult([]) as never);
  vi.mocked(sdk.resourceUsageStartSession).mockResolvedValue(sdkResult({ id: 10 }) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('RecentlyUsedWidget with the real start flow', () => {
  it('says that the forms could not be loaded, refreshes the list and starts on the next press', async () => {
    vi.mocked(sdk.resourceFormsGetRequirements).mockRejectedValueOnce(new TypeError('offline'));
    renderWidget();
    await userEvent.click(await screen.findByRole('button', { name: 'Start Lathe' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith({
        title: 'Session not started',
        description: 'The forms could not be loaded. Please try again.',
      }),
    );
    expect(sdk.resourceUsageStartSession).not.toHaveBeenCalled();
    // `onStartFailed` asks for the list again.
    await waitFor(() => expect(sdk.getRecentlyUsedResources).toHaveBeenCalledTimes(2));

    await userEvent.click(await screen.findByRole('button', { name: 'Start Lathe' }));
    await waitFor(() => expect(sdk.resourceUsageStartSession).toHaveBeenCalledOnce());
  });

  it('shows a spinner on the pressed Start while the forms load', async () => {
    vi.mocked(sdk.resourceFormsGetRequirements).mockReturnValue(new Promise(() => undefined) as never);
    renderWidget();
    const start = await screen.findByRole('button', { name: 'Start Lathe' });
    await userEvent.click(start);

    await waitFor(() => expect(start.querySelector('[class*="spinner"]')).toBeInTheDocument());
    expect(start).toHaveAttribute('data-pending', 'true');
  });

  it('starts the machine on one press, then refreshes the list', async () => {
    renderWidget();
    await userEvent.click(await screen.findByRole('button', { name: 'Start Lathe' }));

    await waitFor(() => expect(sdk.resourceUsageStartSession).toHaveBeenCalledOnce());
    expect(vi.mocked(sdk.resourceUsageStartSession).mock.calls[0][0]).toMatchObject({ path: { resourceId: 1 } });
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    await waitFor(() => expect(sdk.getRecentlyUsedResources).toHaveBeenCalledTimes(2));
  });

  it('asks for the duration estimate first, and keeps the dialog when a refresh no longer offers Start', async () => {
    vi.mocked(sdk.getOneResourceById).mockResolvedValue(lathe({ requireSessionDurationEstimate: true }) as never);
    renderWidget();
    await userEvent.click(await screen.findByRole('button', { name: 'Start Lathe' }));
    await waitFor(() =>
      expect(document.querySelector('[data-cy="session-duration-estimate-dialog"]')).toBeInTheDocument(),
    );

    vi.mocked(sdk.getRecentlyUsedResources).mockResolvedValue(listed(false) as never);
    await client.invalidateQueries({ queryKey: ['GetRecentlyUsedResources'] });

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Start Lathe' })).toBeNull());
    expect(document.querySelector('[data-cy="session-duration-estimate-dialog"]')).toBeInTheDocument();
    expect(sdk.resourceUsageStartSession).not.toHaveBeenCalled();
  });
});
