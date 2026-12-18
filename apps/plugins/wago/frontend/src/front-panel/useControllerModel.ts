import type { WagoDiagnostics } from '../../../diagnostics-types';
import { useControllersQuery } from '../api/queries';

/**
 * The controller's CC100 order number, from its controller record (or, until that list loads, its diagnostics).
 * Null for a controller recorded before variants were (the 751-9301); undefined while neither has loaded.
 */
export function useControllerModel(
  controllerId: number,
  diagnostics: WagoDiagnostics | undefined,
): string | null | undefined {
  const controller = useControllersQuery().data?.find((candidate) => candidate.id === controllerId);
  if (controller) return controller.controllerModel ?? null;
  if (diagnostics) return diagnostics.controllerModel ?? null;
  return undefined;
}
