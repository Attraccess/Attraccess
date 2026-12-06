import { describe, expect, it } from 'vitest';
import type { LinkReceiverDto } from '@attraccess/react-query-client';
import { groupReceivers, linkOutIncomplete, receiverLabel, resolveTargets } from './linkReceivers';

const receiver = (partial: Partial<LinkReceiverDto>): LinkReceiverDto => ({
  nodeId: 'r1',
  name: 'Power off',
  flowId: 2,
  flowName: 'Second',
  flowEnabled: true,
  flowScope: 'resource',
  resourceId: 7,
  resourceName: 'Laser',
  ...partial,
});

describe('resolveTargets', () => {
  it('marks a missing receiver as dangling and one in a switched-off flow as switched off', () => {
    const receivers = [receiver({}), receiver({ nodeId: 'r2', flowId: 3, flowEnabled: false })];

    expect(
      resolveTargets(
        [
          { flowId: 2, nodeId: 'r1' },
          { flowId: 3, nodeId: 'r2' },
          { flowId: 2, nodeId: 'gone' },
          { flowId: 9, nodeId: 'r1' },
        ],
        receivers,
      ).map(({ status }) => status),
    ).toEqual(['ok', 'switchedOff', 'dangling', 'dangling']);
  });
});

describe('groupReceivers', () => {
  const receivers = [receiver({}), receiver({ nodeId: 'g', flowId: 5, flowScope: 'global', resourceId: null })];

  it('offers "this resource" and "global flows" to a resource flow', () => {
    expect(groupReceivers({ kind: 'resource', resourceId: 7, flowId: 1 }, receivers).map((group) => group.key)).toEqual(
      ['thisResource', 'global'],
    );
  });

  it('offers "global flows" and "resources" to a global flow, and leaves out empty groups', () => {
    expect(groupReceivers({ kind: 'global', flowId: 1 }, receivers).map((group) => group.key)).toEqual([
      'global',
      'resources',
    ]);
    expect(groupReceivers({ kind: 'global', flowId: 1 }, [receivers[1]]).map((group) => group.key)).toEqual(['global']);
  });
});

describe('receiverLabel', () => {
  it('names the flow and receiver, and the resource when a global flow picks it', () => {
    expect(receiverLabel(receiver({}), { kind: 'resource', resourceId: 7, flowId: 1 })).toBe('Second › Power off');
    expect(receiverLabel(receiver({}), { kind: 'global', flowId: 1 })).toBe('Laser › Second › Power off');
  });
});

describe('linkOutIncomplete', () => {
  it('needs a target when fixed and a name when by name', () => {
    expect(linkOutIncomplete({})).toBe(true);
    expect(linkOutIncomplete({ mode: 'fixed', targets: [{ flowId: 1, nodeId: 'a' }] })).toBe(false);
    expect(linkOutIncomplete({ mode: 'byName', name: '  ' })).toBe(true);
    expect(linkOutIncomplete({ mode: 'byName', name: 'Power off' })).toBe(false);
  });
});
