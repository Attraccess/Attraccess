import { readFlowDocument } from './flow-document';

const node = { id: 'a', type: 'input.button', position: { x: 1, y: 2 }, data: { label: 'Go' } };
const read = (value: unknown) => readFlowDocument(typeof value === 'string' ? value : JSON.stringify(value));
const codes = (value: unknown) => read(value).problems.map(({ code, details }) => ({ code, ...details }));

describe('readFlowDocument', () => {
  it('reads a flow file and leaves out what is not part of a flow', () => {
    const edge = { id: 'e', source: 'a', target: 'a', sourceHandle: 'output', targetHandle: 'input', animated: true };
    expect(read({ version: 2, exportedAt: 'now', nodes: [{ ...node, selected: true }], edges: [edge] })).toEqual({
      canvas: {
        nodes: [node],
        edges: [{ id: 'e', source: 'a', target: 'a', sourceHandle: 'output', targetHandle: 'input' }],
      },
      problems: [],
    });
  });

  it('fills in what an answer may leave out', () => {
    const { canvas, problems } = read({
      version: 2,
      nodes: [
        { id: 'a', type: 't' },
        { id: 'b', type: 't', data: null },
      ],
      edges: [{ source: 'a', target: 'b' }],
    });
    expect(problems).toEqual([]);
    expect(canvas?.nodes.map(({ position, data }) => ({ position, data }))).toEqual([
      { position: { x: 0, y: 0 }, data: {} },
      { position: { x: 320, y: 0 }, data: {} },
    ]);
    expect(canvas?.edges).toEqual([
      { id: expect.stringMatching(/.{10}/), source: 'a', sourceHandle: null, target: 'b', targetHandle: null },
    ]);
  });

  it('reads the code block of an answer with words around it', () => {
    const block = '```json\n{"version":2,"nodes":[],"edges":[]}\n```';
    expect(read(`Here is your flow:\n\n${block}\nGood luck!`)).toEqual({
      canvas: { nodes: [], edges: [] },
      problems: [],
    });
  });

  it.each([
    [{ nodes: [], edges: [] }, null],
    [{ version: 1, nodes: [], edges: [] }, 1],
    [{ version: '1.0', nodes: [], edges: [] }, '1.0'],
    [{ version: { a: 1 }, nodes: [], edges: [] }, null],
  ])('says that %j is from an earlier version, and still reads it', (file, version) => {
    expect(read(file).canvas).toEqual({ nodes: [], edges: [] });
    expect(codes(file)).toEqual([{ code: 'old_file_version', version }]);
  });

  it('does not guess what a later version means', () => {
    expect(codes({ version: 3, nodes: [], edges: [] })).toEqual([
      {
        code: 'not_a_flow',
        message: 'This file has version 3. This Attraccess only knows version 2.',
        reason: 'newer_version',
      },
    ]);
  });

  it.each([
    ['not json', /^The text is not valid JSON/],
    ['```json\n{"a":\n```', /^The text is not valid JSON/],
    ['[]', /one JSON object/],
    ['null', /one JSON object/],
  ])('refuses %j', (text, message) => {
    const { canvas, problems } = read(text);
    expect(canvas).toBeNull();
    expect(problems).toEqual([
      expect.objectContaining({
        code: 'not_a_flow',
        details: { message: expect.stringMatching(message), reason: expect.any(String) },
      }),
    ]);
  });

  it('names the place of a wrong part', () => {
    const { canvas, problems } = read({ version: 1, nodes: [node, { id: 5, type: 'x' }], edges: 'none' });
    expect(canvas).toBeNull();
    expect(problems.map(({ code, details }) => [code, details.message])).toEqual([
      ['old_file_version', undefined],
      ['not_a_flow', expect.stringMatching(/^nodes\[1\]\.id: /)],
      ['not_a_flow', expect.stringMatching(/^edges: /)],
    ]);
  });
});
