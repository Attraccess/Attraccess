import { describe, expect, it } from 'vitest';
import { formatDocument } from './flowDocument';
import { linesOfEntry } from './jsonLines';

const document = formatDocument(
  JSON.stringify({
    nodes: [
      { id: 'a', data: { nested: [{ id: 'b' }] } },
      { id: 'b', data: {} },
    ],
    edges: [{ id: 'e', source: 'a' }],
  }),
);
const textOf = (list: 'nodes' | 'edges', id: string) => {
  const range = linesOfEntry(document, list, id);
  return range && document.split('\n').slice(range.start, range.end).join('\n').replace(/,$/, '');
};

describe('linesOfEntry', () => {
  it('finds a node or a connection, not an equal ID inside another node', () => {
    expect(JSON.parse(textOf('nodes', 'a') as string)).toMatchObject({ id: 'a', data: { nested: [{ id: 'b' }] } });
    expect(JSON.parse(textOf('nodes', 'b') as string)).toEqual({ id: 'b', data: {} });
    expect(JSON.parse(textOf('edges', 'e') as string)).toEqual({ id: 'e', source: 'a' });
  });

  it('finds nothing for an unknown ID or a text that is not a flow', () => {
    expect(linesOfEntry(document, 'nodes', 'c')).toBeNull();
    expect(linesOfEntry('no json', 'nodes', 'a')).toBeNull();
    expect(linesOfEntry('{}', 'nodes', 'a')).toBeNull();
  });
});
