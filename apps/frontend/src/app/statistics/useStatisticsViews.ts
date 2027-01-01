import { useGetStatisticsViews } from '@attraccess/react-query-client';

/**
 * The user's saved views. The page reads them for the open and the start view, the saved views menu lists them.
 * Figures may wait for them, so a failure is not retried for long. Always asked for again on arrival, so that a view changed on another device opens as it is stored now.
 */
export function useStatisticsViews() {
  return useGetStatisticsViews({}, undefined, { refetchOnMount: 'always', retry: 1 });
}
