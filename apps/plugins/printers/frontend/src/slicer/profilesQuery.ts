import { fetchProfiles } from './slicerApi';

/** The profiles that go with a nozzle of a printer; they change only when a manager changes something. */
export const profilesQuery = (printerId: number, nozzle: string) => ({
  queryKey: ['printers', 'profiles', printerId, nozzle],
  queryFn: () => fetchProfiles(printerId, nozzle),
  staleTime: 60_000,
});
