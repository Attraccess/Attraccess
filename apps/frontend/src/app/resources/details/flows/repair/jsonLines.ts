/** The lines of a node or connection in the formatted JSON of a flow; `end` is exclusive. */
export interface LineRange {
  start: number;
  end: number;
}

type ListName = 'nodes' | 'edges';

function indexInList(document: string, list: ListName, id: string): number {
  try {
    const entries = (JSON.parse(document) as Record<ListName, Array<{ id?: unknown }> | undefined>)[list];
    return entries?.findIndex((entry) => entry?.id === id) ?? -1;
  } catch {
    return -1;
  }
}

/**
 * Where an entry of the `nodes` or `edges` list stands. Counts the opening braces of the list's entries: with an
 * indentation of two spaces these are the only lines that are exactly four spaces and a brace.
 */
export function linesOfEntry(document: string, list: ListName, id: string): LineRange | null {
  const index = indexInList(document, list, id);
  if (index < 0) return null;
  const lines = document.split('\n');
  const listStart = lines.indexOf(`  "${list}": [`);
  let seen = -1;
  for (let line = listStart + 1; line < lines.length; line += 1) {
    if (lines[line] === '    {') seen += 1;
    if (seen === index) {
      const length = lines.slice(line).findIndex((text) => text === '    }' || text === '    },');
      return { start: line, end: line + length + 1 };
    }
  }
  return null;
}
