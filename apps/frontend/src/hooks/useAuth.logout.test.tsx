import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { client as apiClient, UseGetCurrentKeyFn } from '@attraccess/react-query-client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from './useAuth';
import { useDateTimePreferences } from '@attraccess/plugins-frontend-ui';
import { useDateTimePreferencesSync } from './useDateTimePreferencesSync';
import { restoreAuthentication } from '../utils/auth-session';
import * as liveUpdates from '../utils/live-updates';

const messages = vi.hoisted(() => ({ error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock('../components/toastProvider', () => ({ useToastMessage: () => messages }));
let client: QueryClient;
let requestLog: { path: string; method: string }[];
let finish: (response: Response) => void;
let fail: (error: Error) => void;
const storageDescriptors = new Map(
  (['localStorage', 'sessionStorage'] as const).map((area) => [area, Object.getOwnPropertyDescriptor(window, area)!]),
);
const storageMethods = [localStorage, sessionStorage].map((storage) => ({
  storage,
  getItem: storage.getItem,
  setItem: storage.setItem,
  removeItem: storage.removeItem,
}));
function restoreStorage() {
  for (const [area, descriptor] of storageDescriptors) Object.defineProperty(window, area, descriptor);
  for (const { storage, getItem, setItem, removeItem } of storageMethods) {
    Object.assign(storage, { getItem, setItem, removeItem });
  }
}

const originalBase = apiClient.getConfig().baseUrl;
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(liveUpdates, 'stopLiveUpdates');
  window.history.replaceState(null, '', '/');
  requestLog = [];
  apiClient.setConfig({ baseUrl: 'http://localhost' });
  // As in the app: an action does not wait for a connection unless it says so.
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false, networkMode: 'always' } },
  });
  client.setQueryData(UseGetCurrentKeyFn(), { id: 7, username: 'fixture' });
  const mutation = client.getMutationCache().build(client, {
    mutationFn: async (variables: { secret: string }) => ({ secret: variables.secret }),
  });
  await mutation.execute({ secret: 'private-mutation-data' });
  vi.stubGlobal(
    'fetch',
    // The generated client passes a Request; direct fetch calls pass a URL and init.
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const path = new URL(url).pathname;
      requestLog.push({ path, method: init?.method ?? (input instanceof Request ? input.method : 'GET') });
      if (path === '/api/users/me') return json({ id: 7, username: 'fixture' });
      if (path === '/api/auth/two-factor') return json({ required: false, enabled: false });
      if (path === '/api/auth/session/logout-capability') return json({ available: true });
      if (path === '/api/auth/session/logout-everywhere' || path === '/api/auth/session')
        return new Promise<Response>((resolve, reject) => {
          finish = resolve;
          fail = reject;
        });
      throw new Error(`Unexpected request ${url}`);
    }),
  );
});
afterEach(() => {
  cleanup();
  client.clear();
  onlineManager.setOnline(true);
  useDateTimePreferences.setState({ userId: null, dateTimeLocale: null });
  apiClient.setConfig({ baseUrl: originalBase });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  restoreStorage();
});
function mount() {
  return renderHook(() => [useAuth(), useAuth()], {
    wrapper: ({ children }) => (
      <MemoryRouter>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </MemoryRouter>
    ),
  });
}

it.each(['localStorage', 'sessionStorage'] as const)(
  'initializes cookie authentication when the %s getter is unavailable and still cleans the other storage',
  async (area) => {
    const other = area === 'localStorage' ? sessionStorage : localStorage;
    other.setItem('auth', 'legacy-token');
    Object.defineProperty(window, area, {
      configurable: true,
      get() {
        throw new DOMException('Storage unavailable', 'SecurityError');
      },
    });
    const hook = mount();
    await waitFor(() => expect(hook.result.current.every((auth) => auth.isInitialized)).toBe(true));
    await waitFor(() => expect(requestLog.some(({ path }) => path === '/api/users/me')).toBe(true));
    expect(other.getItem('auth')).toBeNull();
  },
);

it.each(['localStorage', 'sessionStorage'] as const)(
  'initializes cookie authentication when %s cleanup fails',
  async (area) => {
    window[area].removeItem = () => {
      throw new DOMException('Storage unavailable', 'SecurityError');
    };
    const hook = mount();
    await waitFor(() => expect(hook.result.current.every((auth) => auth.isInitialized)).toBe(true));
    await waitFor(() => expect(requestLog.some(({ path }) => path === '/api/users/me')).toBe(true));
  },
);

it('keeps local logout separate, disables duplicate submissions across hook users and clears protected cache after success', async () => {
  const hook = mount();
  await waitFor(() => expect(hook.result.current[0].canLogoutEverywhere).toBe(true));
  client.setQueryData(['private-data'], 'sensitive-fixture');
  act(() => {
    hook.result.current[0].logout();
    hook.result.current[1].logoutEverywhere();
  });
  await waitFor(() => expect(hook.result.current[1].logoutPending).toBe(true));
  expect(requestLog.filter((request) => request.path === '/api/auth/session')).toEqual([
    { path: '/api/auth/session', method: 'DELETE' },
  ]);
  expect(requestLog.some((request) => request.path.endsWith('logout-everywhere'))).toBe(false);
  await act(async () => finish(json({})));
  await waitFor(() => expect(hook.result.current.every((auth) => !auth.isAuthenticated)).toBe(true));
  expect(client.getQueryData(['private-data'])).toBeUndefined();
  expect(client.getMutationCache().getAll()).toHaveLength(0);
  act(() => hook.result.current[1].logoutEverywhere());
  expect(requestLog.filter((request) => request.path.endsWith('logout-everywhere'))).toHaveLength(0);
});

it('ends the server session once the connection is back when signing out offline', async () => {
  const hook = mount();
  await waitFor(() => expect(hook.result.current[0].isAuthenticated).toBe(true));
  const sent = () => requestLog.filter(({ method }) => method === 'DELETE');
  act(() => onlineManager.setOnline(false));
  act(() => hook.result.current[0].logout());

  await waitFor(() => expect(hook.result.current.every((auth) => !auth.isAuthenticated)).toBe(true));
  expect(sent()).toHaveLength(0);
  expect(messages.error).not.toHaveBeenCalled();

  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(sent()).toHaveLength(1));
});

it('starts provider logout through the central endpoint and explains a local-only result', async () => {
  const hook = mount();
  await waitFor(() => expect(hook.result.current[0].canLogoutEverywhere).toBe(true));
  act(() => {
    hook.result.current[0].logoutEverywhere();
    hook.result.current[1].logoutEverywhere();
  });
  await waitFor(() =>
    expect(requestLog.filter((request) => request.path.endsWith('logout-everywhere'))).toHaveLength(1),
  );
  await act(async () => finish(json({ kind: 'local_only', reason: 'provider_failed' })));
  await waitFor(() => expect(hook.result.current.every((auth) => !auth.isAuthenticated)).toBe(true));
  expect(messages.warning).toHaveBeenCalled();
  expect(requestLog.some((request) => request.method === 'DELETE')).toBe(false);
});

it('keeps every hook signed out after a lost response and reports that server logout is unconfirmed', async () => {
  const hook = mount();
  await waitFor(() => expect(hook.result.current[0].isAuthenticated).toBe(true));
  act(() => hook.result.current[0].logoutEverywhere());
  await waitFor(() => expect(fail).toBeTypeOf('function'));
  await act(async () => fail(new Error('Network unavailable')));
  await waitFor(() => expect(hook.result.current.every((auth) => !auth.isAuthenticated)).toBe(true));
  expect(messages.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'Logout could not be confirmed' }));
  expect(client.getQueryData(['auth-logout-status'])).toBe('ended');
  expect(client.getMutationCache().getAll()).toHaveLength(0);
});

it.each(['failed', 'partial', 'returned'])(
  'does not claim sign-out from a fabricated %s outcome URL',
  async (outcome) => {
    window.history.replaceState(null, '', `/?ssoLogout=${outcome}`);
    const hook = mount();
    await waitFor(() => expect(hook.result.current[0].isAuthenticated).toBe(true));
    expect(messages.info).not.toHaveBeenCalled();
  },
);

const resultToken = 'r'.repeat(43);
function mockReturn(outcome: string, authenticated: boolean, valid = true) {
  vi.stubGlobal(
    'fetch',
    // The generated client passes a Request; direct fetch calls pass a URL and init.
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const path = new URL(url).pathname;
      requestLog.push({ path, method: init?.method ?? (input instanceof Request ? input.method : 'GET') });
      if (path === '/api/auth/sso/logout-result')
        return valid ? json({ result: outcome }) : new Response('{}', { status: 400 });
      if (path === '/api/users/me')
        return authenticated ? json({ id: 7, username: 'fixture' }) : new Response('{}', { status: 401 });
      if (path === '/api/auth/two-factor') return json({ required: false, enabled: false });
      if (path === '/api/auth/session/logout-capability') return json({ available: true });
      throw new Error(`Unexpected request ${url}`);
    }),
  );
  window.history.replaceState(null, '', `/?ssoLogout=${resultToken}`);
}

it.each(['failed', 'partial', 'returned'])(
  'shows a verified %s return once after confirming local sign-out',
  async (outcome) => {
    client.clear();
    mockReturn(outcome, false);
    const hook = mount();
    await waitFor(() => expect(messages.info).toHaveBeenCalledTimes(1));
    expect(requestLog.filter(({ path }) => path === '/api/auth/sso/logout-result')).toHaveLength(1);
    expect(hook.result.current[0].isAuthenticated).toBe(false);
    expect(window.location.search).toBe('');
    hook.unmount();
    window.history.replaceState(null, '', `/?ssoLogout=${resultToken}`);
    mount();
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(messages.info).toHaveBeenCalledTimes(1);
  },
);

it('does not claim sign-out for a valid old result when the browser has signed in again', async () => {
  mockReturn('partial', true);
  // The router's entry state survives, so navigation blockers still see browser Back on this entry.
  const routerState = { usr: null, key: 'k', idx: 3 };
  window.history.replaceState(routerState, '', window.location.href);
  const hook = mount();
  await waitFor(() => expect(window.location.search).toBe(''));
  expect(window.history.state).toEqual(routerState);
  expect(hook.result.current[0].isAuthenticated).toBe(true);
  expect(messages.info).not.toHaveBeenCalled();
});

it('ignores fabricated or consumed result tokens even when signed out', async () => {
  client.clear();
  mockReturn('partial', false, false);
  mount();
  await waitFor(() => expect(window.location.search).toBe(''));
  expect(messages.info).not.toHaveBeenCalled();
});

// Retain the date-formatting reset introduced on main for both logout actions.
it.each([false, true])(
  'keeps shared formatting reset during logout and after failure (central: %s)',
  async (central) => {
    const user = { id: 7, username: 'fixture', dateTimeLocale: 'en-GB' };
    client.setQueryData(UseGetCurrentKeyFn(), user);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input instanceof Request ? input.url : String(input);
        const path = new URL(url).pathname;
        requestLog.push({ path, method: init?.method ?? (input instanceof Request ? input.method : 'GET') });
        if (path === '/api/auth/session' || path === '/api/auth/session/logout-everywhere') {
          return new Promise<Response>((resolve) => {
            finish = resolve;
          });
        }
        if (path === '/api/users/me') return json(user);
        if (path === '/api/auth/session/logout-capability') return json({ available: true });
        if (path === '/api/auth/two-factor') return json({ required: false, enabled: false });
        throw new Error(`Unexpected request ${url}`);
      }),
    );
    const hook = renderHook(
      () => {
        useDateTimePreferencesSync();
        return [useAuth(), useAuth()];
      },
      {
        wrapper: ({ children }) => (
          <MemoryRouter>
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
          </MemoryRouter>
        ),
      },
    );
    await waitFor(() => expect(useDateTimePreferences.getState().dateTimeLocale).toBe('en-GB'));
    await waitFor(() => expect(hook.result.current[0].canLogoutEverywhere).toBe(true));
    const identityRequests = requestLog.filter(({ path }) => path === '/api/users/me').length;
    act(() => (central ? hook.result.current[0].logoutEverywhere() : hook.result.current[0].logout()));
    expect(liveUpdates.stopLiveUpdates).toHaveBeenCalledOnce();
    await waitFor(() => expect(useDateTimePreferences.getState()).toEqual({ userId: null, dateTimeLocale: null }));
    act(() => client.setQueryData(UseGetCurrentKeyFn(), user));
    await act(async () => {
      await client.invalidateQueries({ queryKey: UseGetCurrentKeyFn() });
    });
    expect(hook.result.current.every((auth) => auth.user === null && !auth.isAuthenticated)).toBe(true);
    expect(useDateTimePreferences.getState()).toEqual({ userId: null, dateTimeLocale: null });
    expect(requestLog.filter(({ path }) => path === '/api/users/me')).toHaveLength(identityRequests);
    // A failed response cannot prove the server retained the session. Keep the
    // established sign-out safeguard until authentication is explicitly restored.
    await act(async () => finish(new Response('{}', { status: 500 })));
    await waitFor(() => expect(messages.error).toHaveBeenCalled());
    expect(hook.result.current.every((auth) => !auth.isAuthenticated)).toBe(true);
    expect(useDateTimePreferences.getState()).toEqual({ userId: null, dateTimeLocale: null });
    await act(async () => {
      await restoreAuthentication(client);
    });
    await waitFor(() => expect(hook.result.current.every((auth) => auth.isAuthenticated)).toBe(true));
    expect(useDateTimePreferences.getState()).toEqual({ userId: user.id, dateTimeLocale: 'en-GB' });
  },
);
