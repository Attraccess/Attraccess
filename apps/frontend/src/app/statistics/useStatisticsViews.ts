import { useGetStatisticsViews } from '@attraccess/react-query-client';

/**
 * The user's saved views. The page reads them for the open and the start view, the saved views menu lists them.
 * Always asked for again on arrival, so that a view changed on another device opens as it is stored now. Figures may
 * wait for them, so a failure is not retried for long.
 */
export function useStatisticsViews() {
  return useGetStatisticsViews({}, undefined, { refetchOnMount: 'always', retry: 1 });
}
