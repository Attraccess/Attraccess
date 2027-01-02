/** The license module a core flow node belongs to; plugin nodes leave with their plugin. */
export function nodeTypeModule(nodeType: string): string | undefined {
  if (nodeType.startsWith('input.resource.maintenance')) return 'maintenance';
  if (nodeType.startsWith('output.resource.billing.')) return 'billing';
  return undefined;
}
