import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ResourceStatus } from '@attraccess/react-query-client';
import * as sdk from '@attraccess/react-query-client/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import usePluginState from '../app/plugins/plugin.state';
import { sdkResult } from '../test-utils/sdk-mock';
import { ResourceListItem } from './ResourceListItem';

vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);
vi.mock('./ResourceImage', () => ({ ResourceImage: () => null }));

function renderRow() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ResourceListItem resource={{ id: 6, name: 'MIG welder' }} onPress={vi.fn()} />
    </QueryClientProvider>,
  );
}

const answer = (status: ResourceStatus | null, activeSessionCount: number | null = 0) =>
  vi
    .mocked(sdk.getResourceStatus)
    .mockResolvedValue(sdkResult({ resourceId: 6, status, activeSessionCount, maxParallelSessions: 1 }));

describe('ResourceListItem status badge', () => {
  beforeEach(() => {
    vi.mocked(sdk.getResourceStatus).mockReset();
    usePluginState.setState({ plugins: [] });
  });

  it('shows Out of Order for an unhealthy resource instead of Available', async () => {
    answer(ResourceStatus.OUT_OF_ORDER);
    renderRow();
    expect(await screen.findByText('Out of Order')).toBeInTheDocument();
    expect(screen.queryByText('Available')).not.toBeInTheDocument();
    expect(sdk.getResourceStatus).toHaveBeenCalledWith(expect.objectContaining({ path: { resourceId: 6 } }));
  });

  it('shows In Maintenance while a session still runs', async () => {
    answer(ResourceStatus.MAINTENANCE, 1);
    renderRow();
    expect(await screen.findByText('In Maintenance')).toBeInTheDocument();
  });

  it('shows Available for a free resource', async () => {
    answer(ResourceStatus.FREE);
    renderRow();
    expect(await screen.findByText('Available')).toBeInTheDocument();
  });
});
