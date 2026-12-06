/**
 * Imported and pasted nodes get new ids, so a "Send to flow" target that points at a receiver inside the imported flow follows its
 * receiver: it now names the flow they are put into and the receiver's new id. Targets in other flows are kept.
 */
export function remapLinkTargets(
  data: Record<string, unknown>,
  idMap: Map<string, string>,
  importedIntoFlowId?: number,
): Record<string, unknown> {
  if (!Array.isArray(data.targets)) return data;
  return {
    ...data,
    targets: data.targets.map((target: unknown) => {
      if (
        typeof target !== 'object' ||
        target === null ||
        Array.isArray(target) ||
        typeof (target as Record<string, unknown>).nodeId !== 'string'
      )
        return target;
      const newNodeId = idMap.get((target as Record<string, string>).nodeId);
      if (!newNodeId) return target;
      return {
        ...target,
        nodeId: newNodeId,
        ...(importedIntoFlowId === undefined ? {} : { flowId: importedIntoFlowId }),
      };
    }),
  };
}
