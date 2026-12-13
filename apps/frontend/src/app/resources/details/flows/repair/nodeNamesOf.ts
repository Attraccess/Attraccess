type NamedNode = { id?: unknown; data?: { label?: unknown; name?: unknown } | null };

const isName = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

/** The names the nodes of a flow's text have, by node ID; empty when the text is not a flow. */
export function nodeNamesOf(document: string): ReadonlyMap<string, string> {
  try {
    const { nodes } = JSON.parse(document) as { nodes?: NamedNode[] };
    return new Map(
      (nodes ?? []).flatMap(({ id, data }) => {
        const name = [data?.label, data?.name].find(isName);
        return typeof id === 'string' && name ? [[id, name] as const] : [];
      }),
    );
  } catch {
    return new Map();
  }
}
