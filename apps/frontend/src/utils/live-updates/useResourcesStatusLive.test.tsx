import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { UseGetResourceStatusKeyFn } from '@attraccess/react-query-client';
import { useResourcesStatusLive } from './useResourcesStatusLive';

type Subscription = { topic: string; resourceId?: number; onUpdate: (event: unknown) => void };
const subscriptions: Subscription[] = [];
vi.mock('./index', () => ({ useLiveUpdates: (props: Subscription) => void subscriptions.push(props) }));

describe('useResourcesStatusLive', () => {
  it('subscribes once to the list topic without a resource id, and refetches the changed resource', () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const onEvent = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    renderHook(() => useResourcesStatusLive({ onEvent }), { wrapper });

    const subscription = subscriptions.at(-1) as Subscription;
    expect(subscription.topic).toBe('resources-status');
    expect(subscription.resourceId).toBeUndefined();

    const event = { resourceId: 12, eventType: 'resource.usage.session_started', timestamp: 'now' };
    subscription.onUpdate(event);
    // cancelRefetch: false, so several users of the hook on one page do not cancel each other's fetch.
    expect(invalidate).toHaveBeenCalledWith(
      { queryKey: UseGetResourceStatusKeyFn({ path: { resourceId: 12 } }) },
      { cancelRefetch: false },
    );
    expect(onEvent).toHaveBeenCalledWith(event);
  });
});
