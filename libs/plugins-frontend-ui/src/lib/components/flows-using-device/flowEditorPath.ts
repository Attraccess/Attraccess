/** Where a flow is edited. */
export function flowEditorPath(flow: { resourceId: number | null; flowId: number }): string {
  return flow.resourceId === null
    ? `/devices/flows/${flow.flowId}`
    : `/resources/${flow.resourceId}/flows/${flow.flowId}`;
}
