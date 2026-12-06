import { canLinkTo, LinkInNodeDataSchema, LinkOutNodeDataSchema, MAX_LINK_TARGETS } from './link-schemas';

const target = (index: number) => ({ flowId: index + 1, nodeId: `in-${index}` });

describe('"Receive from flow" data', () => {
  it('trims the name', () => {
    expect(LinkInNodeDataSchema.parse({ name: '  Power off  ' })).toEqual({ name: 'Power off' });
  });

  it.each([
    ['missing', {}],
    ['empty', { name: '' }],
    ['whitespace only', { name: ' \t\n ' }],
    ['longer than 100 characters', { name: 'x'.repeat(101) }],
  ])('rejects a name that is %s', (_case, data) => {
    expect(LinkInNodeDataSchema.safeParse(data).success).toBe(false);
  });

  it('accepts a name of exactly 100 characters, also after trimming a longer input', () => {
    expect(LinkInNodeDataSchema.safeParse({ name: 'x'.repeat(100) }).success).toBe(true);
    expect(LinkInNodeDataSchema.parse({ name: ` ${'x'.repeat(100)} ` }).name).toHaveLength(100);
  });
});

describe('"Send to flow" data', () => {
  const issues = (data: unknown) => {
    const result = LinkOutNodeDataSchema.safeParse(data);
    return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
  };

  it('defaults to fixed targets and accepts one', () => {
    expect(LinkOutNodeDataSchema.parse({ targets: [target(0)] })).toEqual({ mode: 'fixed', targets: [target(0)] });
  });

  it('rejects fixed mode without a target, also when targets are left out', () => {
    expect(issues({ mode: 'fixed', targets: [] })).toEqual(['targets']);
    expect(issues({})).toEqual(['targets']);
  });

  it('rejects sending by name without a name, or with a blank one', () => {
    expect(issues({ mode: 'byName' })).toEqual(['name']);
    expect(issues({ mode: 'byName', name: '   ' })).toEqual(['name']);
    expect(LinkOutNodeDataSchema.parse({ mode: 'byName', name: ' Alarm ' })).toEqual({
      mode: 'byName',
      name: 'Alarm',
      targets: [],
    });
  });

  it(`accepts ${MAX_LINK_TARGETS} targets and rejects one more`, () => {
    expect(MAX_LINK_TARGETS).toBe(64);
    const targets = Array.from({ length: MAX_LINK_TARGETS + 1 }, (_unused, index) => target(index));
    expect(issues({ targets: targets.slice(0, MAX_LINK_TARGETS) })).toEqual([]);
    expect(issues({ targets })).toEqual(['targets']);
  });

  it('rejects a target node id longer than 100 characters and accepts 100', () => {
    expect(issues({ targets: [{ flowId: 1, nodeId: 'n'.repeat(100) }] })).toEqual([]);
    expect(issues({ targets: [{ flowId: 1, nodeId: 'n'.repeat(101) }] })).toEqual(['targets.0.nodeId']);
  });

  it('rejects a target without a node id or with a flow id that is not a positive integer', () => {
    expect(issues({ targets: [{ flowId: 1, nodeId: '' }] })).toEqual(['targets.0.nodeId']);
    expect(issues({ targets: [{ flowId: 0, nodeId: 'n' }] })).toEqual(['targets.0.flowId']);
    expect(issues({ targets: [{ flowId: 1.5, nodeId: 'n' }] })).toEqual(['targets.0.flowId']);
  });
});

describe('canLinkTo', () => {
  // [sender resource, receiver resource, allowed]; null is a global flow.
  it.each([
    [null, null, true],
    [null, 7, true],
    [7, null, true],
    [7, 7, true],
    [7, 8, false],
  ])('from %p to %p is %p', (sender, receiver, allowed) => {
    expect(canLinkTo(sender, receiver)).toBe(allowed);
  });
});
