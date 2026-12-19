// The arguments of a mocked generated query hook without the placeholder data every server table adds
// FEATURE: server tables keep their rows on screen while the next page loads

/**
 * `useServerTableQuery` passes a `placeholderData` (the previous rows of the same path) to the generated list hook of every server-paged
 * table. Mocks that record the hook's arguments drop it here, so a test checks the request the table asks for and
 * the options the page set; options left empty are dropped with the query key, as the page passed none.
 */
export function withoutPlaceholderData(args: readonly unknown[]): unknown[] {
  const [clientOptions, queryKey, options] = args;
  const { placeholderData: _placeholderData, ...rest } = (options ?? {}) as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return [clientOptions, queryKey, rest];
  return queryKey === undefined ? [clientOptions] : [clientOptions, queryKey];
}
