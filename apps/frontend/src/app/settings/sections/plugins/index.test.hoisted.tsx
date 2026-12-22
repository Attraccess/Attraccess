import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { UserEvent } from '@testing-library/user-event';
import type { PropsWithChildren, ReactElement } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';

interface DeleteOptions {
  onSuccess?: () => void;
  onError?: (error: unknown) => void;
}

/** What the fake API answers for a GET: a failed request has `ok: false`. */
interface ApiResponse {
  ok: boolean;
  json?: () => Promise<unknown>;
}

const hoisted = vi.hoisted(() => ({
  /** The fake API behind the mocked query hooks: answers a GET request path. */
  apiMock: vi.fn<(path: string) => Promise<ApiResponse>>(),
  deleteMutateMock: vi.fn(),
  dependencyPlan: undefined as unknown,
  dependencyPlanError: null as unknown,
  dependencyPlanArgs: undefined as unknown,
  removalPlan: [] as unknown[],
  /** Set: GET /plugins/installed/:name/removal-plan fails with this error. */
  removalPlanError: null as unknown,
  removalPlanArgs: undefined as unknown,
  removeGraphMock: vi.fn(),
  checkAllInstalledPackagesMock: vi.fn(),
  addRegistryMock: vi.fn(),
  testRegistryMock: vi.fn(),
  removeRegistryMock: vi.fn(),
  installPackageMock: vi.fn(),
  replaceInstalledPackageMock: vi.fn(),
  updateInstalledPackagePolicyMock: vi.fn(),
  retryMutateAsyncMock: vi.fn(),
  statusRefetchMock: vi.fn(),
  successToast: vi.fn(),
  errorToast: vi.fn(),
  showToast: vi.fn(),
  plugins: [] as unknown[],
  /** The stored update policy; an Error makes loading it fail. */
  updatePolicy: undefined as unknown,
  setUpdatePolicyMock: vi.fn(),
  pluginSystemStatus: { disabled: false, instanceId: 'original-instance' },
  deleteOptions: undefined as DeleteOptions | undefined,
  reloadPage: vi.fn(),
  warningToast: vi.fn(),
  /** What GET /plugins/:id/data answers, by plugin id (none: the plugin has no data). */
  pluginData: {} as Record<string, unknown>,
  pluginDataLoading: false,
  /** Set: GET /plugins/:id/data fails with this error. */
  pluginDataError: null as unknown,
  /** What GET /plugins/removed-data answers; an Error makes the request fail. */
  removedData: [] as unknown[] | Error,
  deleteRemovedDataMock: vi.fn(),
}));

vi.mock('../../../../utils/reloadPage', () => ({ reloadPage: hoisted.reloadPage }));

vi.mock('@attraccess/react-query-client', async () => {
  const { useQuery } = await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query');
  // The generated query hooks read from the fake API, so tests describe the API as HTTP-like responses per path.
  const fetchJson = async (path: string) => {
    const response = await hoisted.apiMock(path);
    if (!response.ok || !response.json) throw new Error(`Request failed: ${path}`);
    return response.json();
  };
  const withRegistry = (registryId?: string, separator = '?') =>
    registryId ? `${separator}registryId=${encodeURIComponent(registryId)}` : '';
  return {
    UsePluginControllerInstalledPackagesKeyFn: () => ['installed'],
    usePluginControllerInstalledPackagesKey: 'installed',
    useGetPluginsKey: 'GetPlugins',
    useGetPluginSystemStatusKey: 'GetPluginSystemStatus',
    UsePluginControllerListRegistriesKeyFn: () => ['registries'],
    UsePluginControllerUpdatePolicyKeyFn: () => ['update-policy'],
    usePluginControllerUpdatePolicy: () =>
      useQuery({
        queryKey: ['update-policy'],
        queryFn: async () => {
          if (hoisted.updatePolicy instanceof Error) throw hoisted.updatePolicy;
          return hoisted.updatePolicy;
        },
      }),
    usePluginControllerSetUpdatePolicy: () => ({ mutateAsync: hoisted.setUpdatePolicyMock, isPending: false }),
    usePluginControllerInstalledPackages: (_clientOptions: unknown, _key: unknown, options: object) =>
      useQuery({ queryKey: ['installed'], queryFn: () => fetchJson('/api/plugins/installed'), ...options }),
    usePluginControllerListRegistries: (_clientOptions: unknown, _key: unknown, options: object) =>
      useQuery({ queryKey: ['registries'], queryFn: () => fetchJson('/api/plugins/registries'), ...options }),
    usePluginControllerSearchMarketplace: (
      { query: { query, registryId } }: { query: { query: string; registryId?: string } },
      _key: unknown,
      options: object,
    ) =>
      useQuery({
        queryKey: ['search', query, registryId],
        queryFn: () =>
          fetchJson(
            `/api/plugins/marketplace/search?query=${encodeURIComponent(query)}${withRegistry(registryId, '&')}`,
          ),
        ...options,
      }),
    usePluginControllerMarketplacePackage: (
      {
        path: { packageName },
        query: { registryId } = {},
      }: { path: { packageName: string }; query?: { registryId?: string } },
      _key: unknown,
      options: object,
    ) =>
      useQuery({
        queryKey: ['package', packageName, registryId],
        queryFn: () =>
          fetchJson(`/api/plugins/marketplace/${encodeURIComponent(packageName)}${withRegistry(registryId)}`),
        ...options,
      }),
    usePluginControllerInstalledPackageVersions: (
      { path: { packageName } }: { path: { packageName: string } },
      _key: unknown,
      options: object,
    ) =>
      useQuery({
        queryKey: ['versions', packageName],
        queryFn: () => fetchJson(`/api/plugins/installed/${encodeURIComponent(packageName)}/versions`),
        ...options,
      }),
    usePluginControllerDependencyPlan: (args: unknown, _key: unknown, options?: { enabled?: boolean }) => {
      if (options?.enabled !== false) hoisted.dependencyPlanArgs = args;
      return { data: hoisted.dependencyPlan, error: hoisted.dependencyPlanError, isFetching: false };
    },
    usePluginControllerRemovalPlan: (args: unknown, _key: unknown, options?: { enabled?: boolean }) => {
      hoisted.removalPlanArgs = args;
      // Like react-query: a disabled query has neither data nor an error.
      if (options?.enabled === false) return { data: undefined, error: null, isFetching: false };
      if (hoisted.removalPlanError) return { data: undefined, error: hoisted.removalPlanError, isFetching: false };
      return { data: hoisted.removalPlan, error: null, isFetching: false };
    },
    usePluginControllerRemovePackageGraph: () => ({
      mutateAsync: hoisted.removeGraphMock,
      isPending: false,
    }),
    useGetPlugins: () => ({ data: hoisted.plugins }),
    useGetPluginSystemStatus: () => ({
      data: hoisted.pluginSystemStatus,
      refetch: hoisted.statusRefetchMock,
    }),
    usePluginControllerCheckAllInstalledPackages: () => ({
      mutateAsync: hoisted.checkAllInstalledPackagesMock,
      isPending: false,
    }),
    usePluginControllerAddRegistry: () => ({ mutateAsync: hoisted.addRegistryMock, isPending: false }),
    usePluginControllerTestRegistry: () => ({ mutateAsync: hoisted.testRegistryMock, isPending: false }),
    usePluginControllerRemoveRegistry: () => ({
      mutateAsync: hoisted.removeRegistryMock,
      isPending: false,
    }),
    usePluginControllerInstallPackage: () => ({
      mutateAsync: hoisted.installPackageMock,
      isPending: false,
    }),
    usePluginControllerReplaceInstalledPackage: () => ({
      mutateAsync: hoisted.replaceInstalledPackageMock,
      isPending: false,
    }),
    usePluginControllerUpdateInstalledPackagePolicy: () => ({
      mutateAsync: hoisted.updateInstalledPackagePolicyMock,
      isPending: false,
    }),
    useRetryPlugin: () => ({ mutateAsync: hoisted.retryMutateAsyncMock, isPending: false }),
    useDeletePlugin: (_mutationKey: unknown, options: DeleteOptions) => {
      hoisted.deleteOptions = options;
      return { mutate: hoisted.deleteMutateMock, isPending: false };
    },
    useUploadPlugin: () => ({ mutate: vi.fn(), isPending: false }),
    useGetPluginData: (
      { path: { pluginId } }: { path: { pluginId: string } },
      _key: unknown,
      options?: { enabled?: boolean },
    ) => {
      if (options?.enabled === false) return { data: undefined, error: null, isFetching: false };
      if (hoisted.pluginDataError) return { data: undefined, error: hoisted.pluginDataError, isFetching: false };
      return {
        data: hoisted.pluginDataLoading ? undefined : (hoisted.pluginData[pluginId] ?? noData(pluginId)),
        error: null,
        isFetching: hoisted.pluginDataLoading,
      };
    },
    // A real query, so invalidating its key (after a delete, install or upload) fetches the list again.
    useGetRemovedPluginData: () =>
      useQuery({
        queryKey: ['GetRemovedPluginData', {}],
        queryFn: async () => {
          if (hoisted.removedData instanceof Error) throw hoisted.removedData;
          return hoisted.removedData;
        },
      }),
    useGetRemovedPluginDataKey: 'GetRemovedPluginData',
    UseGetRemovedPluginDataKeyFn: () => ['GetRemovedPluginData', {}],
    useDeleteRemovedPluginData: () => ({ mutateAsync: hoisted.deleteRemovedDataMock, isPending: false }),
  };
});

/** The data summary of a plugin that keeps nothing. */
function noData(pluginId: string) {
  return {
    pluginName: null,
    pluginId,
    installed: true,
    tables: [],
    readers: 0,
    bleEndpoints: 0,
    hasData: false,
    protected: false,
    protectionReason: null,
    storageUnknown: false,
  };
}

vi.mock('../../../readerUi/ReaderUiAlerts', () => ({ ReaderUiAlerts: () => null }));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({
    success: hoisted.successToast,
    error: hoisted.errorToast,
    warning: hoisted.warningToast,
    showToast: hoisted.showToast,
  }),
}));

export { hoisted };

/** What a host answers before anybody saved a policy. */
export const DEFAULT_UPDATE_POLICY = {
  checksEnabled: true,
  automaticUpdates: false,
  mode: 'minor',
  schedule: { weekdays: [] as number[], startMinute: 180, durationMinutes: 120 },
  prerelease: false,
  serverTimeZone: 'Asia/Tokyo',
};

let queryClient = new QueryClient();
function QueryWrapper({ children }: PropsWithChildren) {
  return (
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
}
/** Renders with a fresh query client per test; rerender keeps the same wrapper. */
export function renderWithQuery(ui: ReactElement) {
  return render(ui, { wrapper: QueryWrapper });
}

export function resetTestFixture() {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  hoisted.deleteMutateMock.mockReset();
  hoisted.dependencyPlan = undefined;
  hoisted.dependencyPlanError = null;
  hoisted.dependencyPlanArgs = undefined;
  hoisted.removalPlan = [];
  hoisted.removalPlanError = null;
  hoisted.removeGraphMock.mockReset();
  hoisted.removeGraphMock.mockResolvedValue({ ok: true });
  hoisted.checkAllInstalledPackagesMock.mockReset();
  hoisted.addRegistryMock.mockReset();
  hoisted.testRegistryMock.mockReset();
  hoisted.removeRegistryMock.mockReset();
  hoisted.installPackageMock.mockReset();
  hoisted.replaceInstalledPackageMock.mockReset();
  hoisted.updateInstalledPackagePolicyMock.mockReset();
  hoisted.retryMutateAsyncMock.mockReset();
  hoisted.statusRefetchMock.mockReset();
  hoisted.successToast.mockReset();
  hoisted.errorToast.mockReset();
  hoisted.plugins = [];
  hoisted.updatePolicy = DEFAULT_UPDATE_POLICY;
  hoisted.setUpdatePolicyMock.mockReset();
  hoisted.setUpdatePolicyMock.mockImplementation(async ({ body }: { body: unknown }) => body);
  hoisted.pluginSystemStatus = { disabled: false, instanceId: 'original-instance' };
  hoisted.deleteOptions = undefined;
  hoisted.reloadPage.mockReset();
  hoisted.warningToast.mockReset();
  hoisted.pluginData = {};
  hoisted.pluginDataLoading = false;
  hoisted.pluginDataError = null;
  hoisted.removedData = [];
  hoisted.deleteRemovedDataMock.mockReset();
  hoisted.deleteRemovedDataMock.mockResolvedValue({ ok: true, dataDeletionIncomplete: [] });
  // A removal leaves a note for the reloaded page (removalNotice); it must not reach the next test.
  sessionStorage.clear();
  hoisted.statusRefetchMock.mockResolvedValue({ data: hoisted.pluginSystemStatus });
  hoisted.retryMutateAsyncMock.mockResolvedValue({ ok: true });
  hoisted.checkAllInstalledPackagesMock.mockResolvedValue([]);
  hoisted.addRegistryMock.mockResolvedValue({});
  hoisted.testRegistryMock.mockResolvedValue({ ok: true });
  hoisted.removeRegistryMock.mockResolvedValue(undefined);
  hoisted.installPackageMock.mockResolvedValue({});
  hoisted.replaceInstalledPackageMock.mockResolvedValue({});
  hoisted.updateInstalledPackagePolicyMock.mockResolvedValue({});
  hoisted.apiMock.mockReset();
  hoisted.apiMock.mockImplementation((url) => {
    const plugin = {
      name: '@attraccess/plugin-example',
      version: '1.0.0',
      displayName: 'Example',
      description: 'Official integration',
      permissions: [],
      hostRange: '^1.0.0',
      sdkCompatibility: { backend: '^1.0.0', frontend: null },
      repository: null,
      homepage: null,
      license: 'MIT',
      publisher: 'attraccess',
      deprecated: false,
      registry: { id: 'npm', name: 'npm', url: 'https://registry.npmjs.org' },
      classification: 'official' as const,
      classificationReason: 'Published by Attraccess on npm',
      installable: true,
      incompatibilityReason: null,
      integrity: 'sha512-test',
      provenance: null,
    };
    if (url.includes('/api/plugins/installed')) return Promise.resolve({ ok: true, json: async () => [] });
    if (url.endsWith('/api/plugins/registries')) return Promise.resolve({ ok: true, json: async () => [] });
    return Promise.resolve({
      ok: true,
      json: async () => (url.includes('/marketplace/search') ? { results: [plugin], errors: [] } : plugin),
    });
  });
}
export function deferred<T>() {
  let resolve: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve: (value: T) => resolve(value) };
}
/** A plugin's data summary as the API returns it. */
export function makeData(overrides: Record<string, unknown> = {}) {
  return {
    pluginName: 'Cool Plugin',
    pluginId: 'plugin-1',
    installed: true,
    tables: ['plugin_cool_items'],
    readers: 2,
    bleEndpoints: 0,
    hasData: true,
    protected: false,
    protectionReason: null,
    storageUnknown: false,
    ...overrides,
  };
}
export function makePlugin(overrides: Record<string, unknown> = {}) {
  return {
    id: 'plugin-1',
    name: 'Cool Plugin',
    version: '1.2.3',
    pluginDirectory: '/plugins/cool',
    permissions: ['read:resources', 'write:resources'],
    ...overrides,
  };
}
/** Picks an item from a plugin row's actions menu, where Details, Manage version and Remove plugin live. */
export async function chooseRowAction(user: UserEvent, pluginId: string, item: string) {
  const trigger = await waitFor(() => {
    const element = document.querySelector(`[data-cy="plugins-list-actions-button-${pluginId}"]`);
    if (!element) throw new Error(`No actions menu for ${pluginId}`);
    return element;
  });
  await user.click(trigger);
  await user.click(await screen.findByRole('menuitem', { name: item }));
}
beforeEach(resetTestFixture);
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Opens the marketplace registry select and picks a registry by its visible name. */
export async function pickRegistry(user: { click: (element: Element) => Promise<void> }, name: string) {
  const trigger = document.querySelector(
    '[data-cy="marketplace-registry-select"] button, button[data-cy="marketplace-registry-select"]',
  );
  if (!trigger) throw new Error('registry select missing');
  await user.click(trigger);
  await user.click(await screen.findByRole('option', { name }));
}
