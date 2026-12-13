import { Resource, useGetAllResourcesKey } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';

/**
 * The resource as an already loaded /resources list page knows it, for a header that can show before its own request
 * answers. Undefined when no cached page lists it. Read once per render, it never triggers a request.
 */
export function useCachedListResource(resourceId: number): Resource | undefined {
  const queryClient = useQueryClient();
  for (const [, page] of queryClient.getQueriesData<{ data?: Resource[] }>({ queryKey: [useGetAllResourcesKey] })) {
    const found = page?.data?.find((resource) => resource.id === resourceId);
    if (found) return found;
  }
  return undefined;
}
