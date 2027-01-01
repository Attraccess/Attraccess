// The mocked data layer of the statistics page specs
import { vi } from 'vitest';

export const state = {
  permissions: [] as string[],
  data: undefined as unknown,
  error: null as Error | null,
  groups: undefined as unknown,
  resources: undefined as unknown,
  peopleList: undefined as unknown,
  resourceList: undefined as unknown,
  peopleSearch: vi.fn(),
  resourceSearch: vi.fn(),
  allQuery: vi.fn(),
  ownQuery: vi.fn(),
  userLookup: vi.fn(),
  refetch: vi.fn(),
  views: [] as unknown[] | undefined,
  viewsError: false,
  viewsPending: false,
  viewsStale: false,
  viewsOptions: undefined as unknown,
  toast: { success: vi.fn(), error: vi.fn() },
  createView: vi.fn(),
  updateView: vi.fn(),
  deleteView: vi.fn(),
};

export const authMock = () => ({
  useAuth: () => ({ user: { id: 1 }, hasPermission: (permission: string) => state.permissions.includes(permission) }),
});

export async function reactQueryMock(importOriginal: <T>() => Promise<T>) {
  const statistics =
    (spy: (options: unknown) => void) =>
    (options: unknown, _key: unknown, { enabled }: { enabled: boolean }) => {
      if (!enabled) return {};
      spy(options);
      return { data: state.data, error: state.error, refetch: state.refetch };
    };
  const list =
    (name: 'peopleList' | 'resourceList', spy: (options: unknown) => void) =>
    (options: unknown, _key: unknown, { enabled }: { enabled: boolean }) => {
      if (enabled) spy(options);
      return { data: undefined, isLoading: false, isError: false, hasNextPage: false, ...(state[name] as object) };
    };
  return {
    ...(await importOriginal<object>()),
    useGetStatisticsViews: (_client: unknown, _key: unknown, options: unknown) => {
      state.viewsOptions = options;
      return {
        data: state.viewsPending || state.viewsError ? undefined : state.views,
        isError: state.viewsError,
        // Stale views are those of an earlier visit, while the current ones are on their way.
        isFetchedAfterMount: !state.viewsPending && !state.viewsStale,
        refetch: state.refetch,
      };
    },
    useCreateStatisticsView: () => ({ mutateAsync: state.createView }),
    useUpdateStatisticsView: () => ({ mutateAsync: state.updateView }),
    useDeleteStatisticsView: () => ({ mutateAsync: state.deleteView, isPending: false }),
    useGetUsageStatistics: statistics(state.allQuery),
    useGetMyUsageStatistics: statistics(state.ownQuery),
    useResourceGroupsGetMany: () => state.groups,
    useGetAllResources: () => state.resources,
    useGetAllResourcesInfinite: list('resourceList', state.resourceSearch),
    useFindMany: (options: unknown, _key: unknown, { enabled }: { enabled: boolean }) => {
      if (enabled) state.userLookup(options);
      return { data: { data: [{ id: 7, username: 'ada', firstName: 'Ada', lastName: null }] }, isSuccess: true };
    },
    useFindManyInfinite: list('peopleList', state.peopleSearch),
  };
}
