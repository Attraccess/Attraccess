// Hides the card of the machine page where no printer is assigned.
import { useQuery } from '@tanstack/react-query';
import type { ResourceSectionState } from '@attraccess/plugins-frontend-sdk';
import { fetchMachineView } from '../api';
import { machineViewKey } from './PrinterPanel';

export function usePrinterSection(resourceId: number): ResourceSectionState {
  const view = useQuery({ queryKey: machineViewKey(resourceId), queryFn: () => fetchMachineView(resourceId) });
  return { isLoading: view.isLoading, isEmpty: !view.isLoading && !view.data && !view.isError };
}
