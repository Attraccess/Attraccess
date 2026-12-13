import { describe, expect, it } from 'vitest';
import type { LinkReceiverDto } from '@attraccess/react-query-client';
import { groupReceivers, linkOutIncomplete, receiverLabel, resolveTargets, withCanvasReceivers } from './linkReceivers';

const receiver = (partial: Partial<LinkReceiverDto>): LinkReceiverDto => ({
  nodeId: 'r1',
  name: 'Power off',
  flowId: 2,
  flowName: 'Second',
  flowEnabled: true,
  flowStopped: false,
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

  it('marks a receiver in a stopped flow as stopped, also when the flow is switched off', () => {
    const receivers = [receiver({ flowStopped: true, flowEnabled: false })];
    expect(resolveTargets([{ flowId: 2, nodeId: 'r1' }], receivers)[0].status).toBe('stopped');
  });
});

describe('groupReceivers', () => {
  const receivers = [receiver({}), receiver({ nodeId: 'g', flowId: 5, flowScope: 'global', resourceId: null })];

  it('offers "this resource" and "global flows" to a resource flow', () => {
    expect(groupReceivers({ kind: 'resource', resourceId: 7, flowId: 1 }, receivers).map((group) => group.key)).toEqual(
      ['thisResource', 'global'],
    );
  });

  it('leaves out receivers of another resource from a resource flow', () => {
    const foreign = receiver({ nodeId: 'x', flowId: 9, resourceId: 8, resourceName: 'Drill' });
    const groups = groupReceivers({ kind: 'resource', resourceId: 7, flowId: 1 }, [...receivers, foreign]);
    expect(groups.flatMap((group) => group.receivers.map((entry) => entry.nodeId))).toEqual(['r1', 'g']);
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

describe('withCanvasReceivers', () => {
  const owner = { kind: 'resource', resourceId: 7, flowId: 2 } as const;
  const node = (id: string, type: string, name?: string) => ({ id, type, data: name === undefined ? {} : { name } });

  it("takes the open flow's receivers from the canvas, saved or not, named only", () => {
    const merged = withCanvasReceivers(
      [receiver({})],
      owner,
      [
        node('r1', 'link.in', 'Power off'),
        node('new', 'link.in', ' Fresh '),
        node('blank', 'link.in', ''),
        node('t', 'timer'),
      ],
      undefined,
    );
    expect(merged.map(({ nodeId, name, flowName }) => [nodeId, name, flowName])).toEqual([
      ['r1', 'Power off', 'Second'],
      ['new', 'Fresh', 'Second'],
    ]);
  });

  it('drops a saved receiver deleted on the canvas and renames one renamed there; other flows stay', () => {
    const merged = withCanvasReceivers(
      [receiver({}), receiver({ nodeId: 'deleted' }), receiver({ nodeId: 'elsewhere', flowId: 3 })],
      owner,
      [node('r1', 'link.in', 'Renamed')],
      undefined,
    );
    expect(merged.map(({ nodeId, name, flowId }) => [nodeId, name, flowId])).toEqual([
      ['elsewhere', 'Power off', 3],
      ['r1', 'Renamed', 2],
    ]);
  });

  it('takes the open flow from the flow list when it has no saved receiver', () => {
    const merged = withCanvasReceivers([], owner, [node('new', 'link.in', 'Fresh')], {
      name: 'Night',
      enabled: false,
    });
    expect(merged).toEqual([
      {
        nodeId: 'new',
        name: 'Fresh',
        flowId: 2,
        flowName: 'Night',
        flowEnabled: false,
        flowStopped: false,
        flowScope: 'resource',
        resourceId: 7,
        resourceName: null,
      },
    ]);
  });
});
