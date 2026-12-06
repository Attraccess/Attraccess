import { Test } from '@nestjs/testing';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { FlowVariableRecord, ResourceFlowVariableScope } from '@attraccess/application-models';
import { FLOW_VARIABLE_STORE, FlowVariableKey, FlowVariableStore } from '../flow-variable-store.port';
import { projectAuditRow } from '../../../audit/recorder/audit-row';
import { AUDIT_RECORDER } from '../../../audit/recorder/audit-event';
import { ResourceFlowVariablesService } from './resource-flow-variables.service';
import { ResourceFlowVariableChangedEvent } from '../events/flow-variable-changed.event';

const { GLOBAL, RESOURCE, FLOW } = ResourceFlowVariableScope;
const NONE = { resourceId: null, flowId: null };
const of = (resourceId: number | null, flowId: number | null = null) => ({ resourceId, flowId });
const from = (resourceId: number | null, flowId: number | null = null) => ({ resourceId, globalFlowId: null, flowId });

describe('ResourceFlowVariablesService', () => {
  let service: ResourceFlowVariablesService;
  let emitter: { emit: jest.Mock };
  const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
  let rows: FlowVariableRecord[];

  const same = (row: FlowVariableRecord, key: FlowVariableKey) =>
    row.scope === key.scope && row.key === key.key && row.resourceId === key.resourceId && row.flowId === key.flowId;

  /** An in-memory FlowVariableStore. */
  const fakeStore: FlowVariableStore = {
    find: async (key) => rows.find((row) => same(row, key)) ?? null,
    findMany: async (scope, owner, keys) =>
      rows.filter(
        (row) =>
          row.scope === scope &&
          row.resourceId === owner.resourceId &&
          row.flowId === owner.flowId &&
          keys.includes(row.key),
      ),
    findVisibleTo: async (owner) =>
      rows.filter(
        (row) =>
          row.scope === GLOBAL ||
          (row.scope === RESOURCE && row.resourceId === owner.resourceId) ||
          (row.scope === FLOW && row.flowId === owner.flowId),
      ),
    list: async (owner) =>
      rows.filter(
        (row) =>
          row.scope === GLOBAL ||
          (row.scope === RESOURCE && row.resourceId === owner.resourceId) ||
          (row.scope === FLOW && row.flowId === owner.flowId),
      ),
    save: async (key, value, valueType, existing) => {
      const persisted: FlowVariableRecord = {
        createdAt: new Date(),
        ...(existing ?? {}),
        id: existing?.id ?? rows.length + 1,
        ...key,
        value,
        valueType,
        updatedAt: new Date(),
      };
      const idx = rows.findIndex((row) => same(row, key));
      if (idx >= 0) rows[idx] = persisted;
      else rows.push(persisted);
      return persisted;
    },
    delete: async (key) => {
      const before = rows.length;
      rows = rows.filter((row) => !same(row, key));
      return rows.length < before;
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    rows = [];
    emitter = { emit: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      providers: [
        ResourceFlowVariablesService,
        { provide: FLOW_VARIABLE_STORE, useValue: fakeStore },
        { provide: EventEmitter2, useValue: emitter },
        { provide: AUDIT_RECORDER, useValue: audit },
      ],
    }).compile();

    service = moduleRef.get(ResourceFlowVariablesService);
  });

  it('returns undefined for missing var', async () => {
    expect(await service.get(GLOBAL, NONE, 'missing')).toBeUndefined();
  });

  it('upserts and returns parsed value', async () => {
    await service.set(GLOBAL, NONE, 'count', 42, from(null));
    expect(await service.get(GLOBAL, NONE, 'count')).toBe(42);
  });

  it('emits event only when value actually changes', async () => {
    await service.set(RESOURCE, of(7), 'k', { a: 1 }, from(7));
    await service.set(RESOURCE, of(7), 'k', { a: 1 }, from(7));
    expect(emitter.emit).toHaveBeenCalledTimes(1);
    const [name, evt] = emitter.emit.mock.calls[0];
    expect(name).toBe('resource.flow.variable.changed');
    expect(evt).toBeInstanceOf(ResourceFlowVariableChangedEvent);
    expect(evt.previousValue).toBeUndefined();
    expect(evt.newValue).toEqual({ a: 1 });
  });

  it('emits with previousValue on update', async () => {
    await service.set(RESOURCE, of(7), 'k', 'a', from(7));
    emitter.emit.mockClear();
    await service.set(RESOURCE, of(7), 'k', 'b', from(7));
    expect(emitter.emit).toHaveBeenCalledTimes(1);
    const [, evt] = emitter.emit.mock.calls[0];
    expect(evt.previousValue).toBe('a');
    expect(evt.newValue).toBe('b');
  });

  it('getAll returns the variables split by scope', async () => {
    await service.set(RESOURCE, of(7), 'foo', 1, from(7));
    await service.set(GLOBAL, NONE, 'bar', 'baz', from(7));
    await service.set(FLOW, of(null, 3), 'step', 'two', from(7, 3));
    expect(await service.getAll(of(7, 3))).toEqual({
      flow: { step: 'two' },
      resource: { foo: 1 },
      global: { bar: 'baz' },
    });
  });

  it('delete removes the row', async () => {
    await service.set(GLOBAL, NONE, 'k', 'v', from(null));
    await service.delete(GLOBAL, NONE, 'k');
    expect(await service.get(GLOBAL, NONE, 'k')).toBeUndefined();
  });

  describe('flow scope', () => {
    it('keeps one value per flow and never mixes it with the other scopes of the same key', async () => {
      await service.set(FLOW, of(null, 1), 'x', 'flow one', from(7, 1));
      await service.set(FLOW, of(null, 2), 'x', 'flow two', from(7, 2));
      await service.set(RESOURCE, of(7), 'x', 'resource', from(7));
      await service.set(GLOBAL, NONE, 'x', 'global', from(7));

      expect(await service.get(FLOW, of(7, 1), 'x')).toBe('flow one');
      expect(await service.get(FLOW, of(7, 2), 'x')).toBe('flow two');
      expect(await service.get(RESOURCE, of(7, 1), 'x')).toBe('resource');
      expect(await service.get(GLOBAL, of(7, 1), 'x')).toBe('global');
      expect(await service.get(FLOW, of(7, 3), 'x')).toBeUndefined();
      expect((await service.getAll(of(7, 2))).flow).toEqual({ x: 'flow two' });
    });

    it('names the owning flow and the flow that made the change in the event', async () => {
      await service.set(FLOW, of(null, 4), 'x', 1, { resourceId: 7, globalFlowId: null, flowId: 9 });

      const [, evt] = emitter.emit.mock.calls[0];
      expect(evt).toMatchObject({
        scope: 'flow',
        resourceId: null,
        flowId: 4,
        changedByFlowId: 9,
        sourceResourceId: 7,
      });
    });
  });

  describe('audit', () => {
    const actor = { id: 9, authenticationMethod: 'api-token' as const, apiTokenId: 3 };
    const editor = (resourceId: number | null = 5, flow: { id: number; name: string } | null = null) => ({
      actor,
      resourceId,
      flow,
    });

    it('records a user changing a value with before and after, and never records the flow runtime', async () => {
      await service.set(RESOURCE, of(5), 'mode', 'a', from(5));
      await service.set(RESOURCE, of(5), 'mode', 'b', from(5), editor());

      expect(audit.record).toHaveBeenCalledTimes(1);
      const event = audit.record.mock.calls[0][0];
      expect(event).toMatchObject({
        domain: 'resource',
        action: 'flow_variable.set',
        actor,
        subject: { type: 'resource', id: 5 },
        details: { scope: 'resource', key: 'mode', valueType: 'string', 'before.value': '"a"', 'after.value': '"b"' },
      });
      expect(projectAuditRow(event)).not.toBeNull();
    });

    it('records a first value without a before value, under the route resource for a global variable', async () => {
      await service.set(GLOBAL, of(5), 'limit', 3, from(5), editor());
      const event = audit.record.mock.calls[0][0];
      expect(event.subject).toEqual({ type: 'resource', id: 5 });
      expect(event.details).toEqual({ scope: 'global', key: 'limit', valueType: 'number', 'after.value': '3' });
    });

    it('names the flow of a flow variable and records a global flow editor under the flow', async () => {
      const flow = { id: 12, name: 'Cooling' };
      await service.set(FLOW, of(null, 12), 'step', 1, from(null), editor(5, flow));
      await service.set(FLOW, of(null, 12), 'step', 2, from(null), editor(null, flow));

      const [inResource, inGlobalFlow] = audit.record.mock.calls.map(([event]) => event);
      expect(inResource.subject).toEqual({ type: 'resource', id: 5 });
      expect(inResource.details).toMatchObject({ scope: 'flow', flowId: 12, flowName: 'Cooling', key: 'step' });
      expect(inGlobalFlow.subject).toEqual({ type: 'flow', id: 12 });
      expect(inGlobalFlow.details).toMatchObject({
        scope: 'flow',
        flowId: 12,
        'before.value': '1',
        'after.value': '2',
      });
      expect(projectAuditRow(inResource)).not.toBeNull();
      expect(projectAuditRow(inGlobalFlow)).not.toBeNull();
    });

    it('records nothing when the value is unchanged', async () => {
      await service.set(RESOURCE, of(5), 'mode', 'a', from(5), editor());
      audit.record.mockClear();
      await service.set(RESOURCE, of(5), 'mode', 'a', from(5), editor());
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('records a delete that removed a row, and nothing for a missing key', async () => {
      await service.set(RESOURCE, of(5), 'mode', 'a', from(5));
      await service.delete(RESOURCE, of(5), 'missing', editor());
      expect(audit.record).not.toHaveBeenCalled();

      await service.delete(RESOURCE, of(5), 'mode', editor());
      const event = audit.record.mock.calls[0][0];
      expect(event).toMatchObject({
        action: 'flow_variable.deleted',
        actor,
        subject: { type: 'resource', id: 5 },
        details: { scope: 'resource', key: 'mode', valueType: 'string', 'before.value': '"a"' },
      });
      expect(projectAuditRow(event)).not.toBeNull();
    });

    it('does not audit a delete without an actor', async () => {
      await service.set(RESOURCE, of(5), 'mode', 'a', from(5));
      await service.delete(RESOURCE, of(5), 'mode');
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('redacts the value of a secret-looking key and bounds a huge value', async () => {
      await service.set(RESOURCE, of(5), 'apiToken', 'hunter2', from(5), editor());
      expect(audit.record.mock.calls[0][0].details['after.value']).toBe('[redacted]');

      await service.set(RESOURCE, of(5), 'blob', 'x'.repeat(20000), from(5), editor());
      const event = audit.record.mock.calls[1][0];
      expect(Buffer.byteLength(JSON.stringify(event.details), 'utf8')).toBeLessThanOrEqual(4096);
      expect(projectAuditRow(event)).not.toBeNull();
    });
  });
});
