import type { WagoResourceDiagnostics } from '../../../diagnostics-types';

export type ResourceController = WagoResourceDiagnostics['controllers'][number];
export type ResourceReference = ResourceController['references'][number];

/** The nodes with a problem, once each. */
export function nodeProblems(controller: ResourceController): ResourceReference[] {
  const byNode = new Map<string, ResourceReference>();
  for (const reference of controller.references) {
    if (reference.invalid || reference.conflict) byNode.set(reference.nodeId, reference);
  }
  return [...byNode.values()];
}

export function usesWago(data: WagoResourceDiagnostics): boolean {
  return data.controllers.length > 0 || data.invalidControllerReferences > 0 || data.truncated;
}

export const controllerPath = (controllerId: number) => `/wago/controllers/${controllerId}/configuration`;
