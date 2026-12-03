import type { PluginAuditEntry, PluginAuditPage, PluginContext } from '@attraccess/plugins-backend-sdk';
import { auditSubjectId } from './audit.service';
import { MatterHistoryService } from './history.service';
import { triggerFor } from './ingestion.service';

const NODE = '0f6c1f3e-1d2b-4c4d-9e8f-0a1b2c3d4e5f';
const entry = (id: string, details: PluginAuditEntry['details']): PluginAuditEntry => ({
  id,
  at: new Date('2026-12-01T12:00:00.000Z'),
  domain: 'matter',
  action: 'matter.lock_operated',
  operationId: 'op',
  outcome: 'succeeded',
  actor: { kind: 'system' },
  subject: { type: 'matter.node', id: auditSubjectId(NODE) },
  details,
});

describe('MatterHistoryService', () => {
  const contextWith = (query?: (q: unknown) => Promise<PluginAuditPage>) =>
    ({ audit: { record: jest.fn(), ...(query ? { query } : {}) } }) as unknown as PluginContext;

  it("reads the node's entries from its own audit domain and keeps only Actuation History entries of that node", async () => {
    const query = jest.fn(async (): Promise<PluginAuditPage> => ({
      status: 'ok',
      items: [
        entry('2', { nodeRef: NODE, category: 'security', origin: 'keypad', observation: 'live' }),
        // A lifecycle entry of the node: audit log, not history.
        entry('3', { nodeRef: NODE }),
        // Another node whose derived subject ID collides.
        entry('4', { nodeRef: '11111111-1111-4111-8111-111111111111', category: 'security' }),
      ],
      nextCursor: null,
    }));
    const page = await new MatterHistoryService(contextWith(query)).page(NODE, 'cursor', 500);
    expect(query).toHaveBeenCalledWith({
      domain: 'matter',
      subject: { type: 'matter.node', id: auditSubjectId(NODE) },
      cursor: 'cursor',
      limit: 100,
    });
    expect(page).toMatchObject({
      status: 'ok',
      nextCursor: null,
      items: [{ id: '2', category: 'security', origin: 'keypad', observation: 'live', deviceTimestamp: null }],
    });
  });

  it('reads on past lifecycle entries until the page is full, asking only for the entries still missing', async () => {
    const log = [
      entry('9', { nodeRef: NODE, category: 'security' }),
      entry('8', { nodeRef: NODE }),
      entry('7', { nodeRef: NODE }),
      entry('6', { nodeRef: NODE, category: 'security' }),
      entry('5', { nodeRef: NODE, category: 'security' }),
      entry('4', { nodeRef: NODE, category: 'security' }),
    ];
    const query = jest.fn(async (q: unknown): Promise<PluginAuditPage> => {
      const { cursor, limit } = q as { cursor?: string; limit: number };
      const from = cursor ? log.findIndex((item) => item.id === cursor) + 1 : 0;
      const items = log.slice(from, from + limit);
      return { status: 'ok', items, nextCursor: from + limit < log.length ? (items.at(-1)?.id ?? null) : null };
    });
    const history = new MatterHistoryService(contextWith(query));
    const first = await history.page(NODE, undefined, 3);
    expect(first).toMatchObject({ status: 'ok', nextCursor: '5', items: [{ id: '9' }, { id: '6' }, { id: '5' }] });
    expect(query.mock.calls.map(([q]) => (q as { limit: number }).limit)).toEqual([3, 2]);
    expect(await history.page(NODE, '5', 3)).toMatchObject({ status: 'ok', nextCursor: null, items: [{ id: '4' }] });
  });

  it('includes commissioning and removal, and keeps the requesting user in the audit log only', async () => {
    const query = jest.fn(async (): Promise<PluginAuditPage> => ({
      status: 'ok',
      items: [
        { ...entry('7', { nodeRef: NODE, previousState: 'claimed' }), action: 'matter.node_removed_from_fabric' },
        { ...entry('6', { nodeRef: NODE, category: 'security', requestedBy: 12 }), action: 'matter.command_outcome' },
        { ...entry('5', { nodeRef: NODE, fabricId: '1', nodeId: '5' }), action: 'matter.node_commissioned' },
        { ...entry('4', { nodeRef: NODE }), action: 'matter.node_claimed' },
      ],
      nextCursor: null,
    }));
    const page = await new MatterHistoryService(contextWith(query)).page(NODE);
    expect(page).toMatchObject({
      status: 'ok',
      items: [
        { id: '7', action: 'matter.node_removed_from_fabric', category: 'security' },
        { id: '6', action: 'matter.command_outcome' },
        { id: '5', action: 'matter.node_commissioned', category: 'security' },
      ],
    });
    expect(page.status === 'ok' && page.items[1].details).not.toHaveProperty('requestedBy');
  });

  it('is unavailable, never empty, when the host cannot read the audit log', async () => {
    expect(await new MatterHistoryService(contextWith()).page(NODE)).toEqual({ status: 'unavailable' });
    const down = async (): Promise<PluginAuditPage> => ({ status: 'unavailable' });
    expect(await new MatterHistoryService(contextWith(down)).page(NODE)).toEqual({ status: 'unavailable' });
  });
});

describe('reconciliation triggers of the event stream', () => {
  it('reads a foreign stream as a sidecar restart and every other reason as missed events', () => {
    expect(triggerFor('foreign-stream')).toBe('sidecar_restart');
    for (const reason of ['expired', 'evicted', 'future', 'malformed', 'sequence-gap'] as const) {
      expect(triggerFor(reason)).toBe('missed_sequence');
    }
  });
});
