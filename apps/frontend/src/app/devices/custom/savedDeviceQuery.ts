/** Nothing is kept for the next visit: a form must not start from stale data. */
export const SAVED_DEVICE_QUERY = {
  gcTime: 0,
  refetchOnWindowFocus: false,
  retry: (failures: number) => failures < 2,
};
