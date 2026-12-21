import { DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import { FlowVariableRecord, ResourceFlowVariableScope } from '@attraccess/application-models';
import { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import supertest from 'supertest';
import { ResourceListVisibilityService } from '../../visibility/resource-list-visibility.service';
import { FakeFlowGraphStore, FakeFlowResourceDirectory } from '../fixtures/fake-flow-graph-store.test-fixture';
import type { FlowVariableKey, FlowVariableStore } from '../flow-variable-store.port';
import { NamedFlowsService } from '../named-flows.service';
import type { ResourceFlowsService } from '../resource-flows.service';
import { GlobalFlowVariablesController } from './global-flow-variables.controller';
import { ResourceFlowScopedVariablesController } from './resource-flow-scoped-variables.controller';
import { ResourceFlowVariablesController } from './resource-flow-variables.controller';
import { ResourceFlowVariablesService } from './resource-flow-variables.service';
import { noFlowEditSessions } from '../edit-session/no-edit-mode.test-fixture';

const { GLOBAL, RESOURCE, FLOW } = ResourceFlowVariableScope;

const same = (row: FlowVariableRecord, key: FlowVariableKey) =>
  row.scope === key.scope && row.key === key.key && row.resourceId === key.resourceId && row.flowId === key.flowId;

const visibleTo = (owner: { resourceId: number | null; flowId: number | null }) => (row: FlowVariableRecord) =>
  row.scope === GLOBAL ||
  (row.scope === RESOURCE && row.resourceId === owner.resourceId) ||
  (row.scope === FLOW && row.flowId === owner.flowId);

/**
 * The variable routes of a resource flow (`resources/:resourceId/flows/:flowId/variables`), of a global flow
 * (`flows/:flowId/variables`) and of a resource (`resources/:resourceId/flow-variables`), over HTTP with the real
 * services: which flow a route reaches, which scopes it accepts and what the audit row names.
 */
describe('flow variable routes', () => {
  let rows: FlowVariableRecord[];
  let nextId: number;
  const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
  const store = {
    find: jest.fn(async (key: FlowVariableKey) => rows.find((row) => same(row, key)) ?? null),
    findMany: jest.fn(async () => []),
    findVisibleTo: jest.fn(async (owner: { resourceId: number | null; flowId: number | null }) =>
      rows.filter(visibleTo(owner)),
    ),
    list: jest.fn(async (owner: { resourceId: number | null; flowId: number | null }) => {
      // Like the real store: global first, then the resource's, then the flow's.
      const order = [GLOBAL, RESOURCE, FLOW];
      return rows.filter(visibleTo(owner)).sort((a, b) => order.indexOf(a.scope) - order.indexOf(b.scope));
    }),
    save: jest.fn(async (key: FlowVariableKey, value: string, valueType, existing: FlowVariableRecord | null) => {
      const saved: FlowVariableRecord = {
        id: existing?.id ?? nextId++,
        ...key,
        value,
        valueType,
        createdAt: existing?.createdAt ?? new Date(0),
        updatedAt: new Date(0),
      };
      rows = [...rows.filter((row) => !same(row, key)), saved];
      return saved;
    }),
    delete: jest.fn(async (key: FlowVariableKey) => {
      const before = rows.length;
      rows = rows.filter((row) => !same(row, key));
      return rows.length < before;
    }),
  } satisfies FlowVariableStore;

  // Resource 7 has the flows 1 ("Main flow") and 2 ("Alarm"), resource 8 has flow 3; 4 and 5 are global flows.
  const graph = new FakeFlowGraphStore();
  graph.addFlow({ name: 'Main flow', scope: 'resource', resourceId: 7 });
  graph.addFlow({ name: 'Alarm', scope: 'resource', resourceId: 7 });
  graph.addFlow({ name: 'Other machine', scope: 'resource', resourceId: 8 });
  graph.addFlow({ name: 'Notify' });
  graph.addFlow({ name: 'Report' });
  const resources = new FakeFlowResourceDirectory();
  resources.addResource(7);
  resources.addResource(8);
  const flows = new NamedFlowsService(
    graph,
    {} as ResourceFlowsService,
    audit as never,
    resources,
    {
      emit: jest.fn(),
    } as never,
    {} as never,
    noFlowEditSessions(),
  );
  const variables = new ResourceFlowVariablesService(store, { emit: jest.fn() } as never, audit as never);
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [
        ResourceFlowScopedVariablesController,
        GlobalFlowVariablesController,
        ResourceFlowVariablesController,
      ],
      providers: [
        { provide: NamedFlowsService, useValue: flows },
        { provide: ResourceFlowVariablesService, useValue: variables },
        { provide: ResourceListVisibilityService, useValue: { canSee: jest.fn(async () => true) } },
      ],
    })
      .overrideGuard(DualAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          context.switchToHttp().getRequest().user = {
            id: 9,
            authenticationMethod: 'session',
            effectivePermissions: new Set(['resources.update']),
          };
          return true;
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());

  const row = (id: number, scope: ResourceFlowVariableScope, key: string, owner: Partial<FlowVariableRecord> = {}) =>
    ({
      id,
      scope,
      key,
      resourceId: null,
      flowId: null,
      value: JSON.stringify(key),
      valueType: 'string',
      createdAt: new Date(0),
      updatedAt: new Date(0),
      ...owner,
    }) as FlowVariableRecord;

  beforeEach(() => {
    jest.clearAllMocks();
    nextId = 100;
    rows = [
      row(1, GLOBAL, 'g'),
      row(2, RESOURCE, 'r7', { resourceId: 7 }),
      row(3, RESOURCE, 'r8', { resourceId: 8 }),
      row(4, FLOW, 'f1', { flowId: 1 }),
      row(5, FLOW, 'f2', { flowId: 2 }),
      row(6, FLOW, 'f4', { flowId: 4 }),
    ];
  });

  const http = () => supertest(app.getHttpServer());
  const keys = (body: Array<{ key: string }>) => body.map((variable) => variable.key);
  /** Nothing stored changed and nothing was audited. */
  const expectNothingWritten = (before: FlowVariableRecord[]) => {
    expect(rows).toEqual(before);
    expect(store.save).not.toHaveBeenCalled();
    expect(store.delete).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  };

  describe('of a resource flow', () => {
    it('lists the global variables, those of the resource and those of this flow only', async () => {
      const { body } = await http().get('/resources/7/flows/2/variables').expect(200);

      expect(keys(body)).toEqual(['g', 'r7', 'f2']);
      expect(store.list).toHaveBeenCalledWith({ resourceId: 7, flowId: 2 });
      expect(body[2]).toMatchObject({ scope: FLOW, flowId: 2, resourceId: null, value: 'f2' });
    });

    it.each([
      ['an unknown flow', '/resources/7/flows/99/variables'],
      ['a flow of another resource', '/resources/7/flows/3/variables'],
      ['a global flow', '/resources/7/flows/4/variables'],
      ['an unknown resource', '/resources/99/flows/1/variables'],
    ])('answers 404 for %s, reads nothing and writes nothing', async (_case, base) => {
      const before = [...rows];

      await http().get(base).expect(404);
      await http().put(`${base}/flow/x`).send({ value: 1 }).expect(404);
      await http().put(`${base}/resource/x`).send({ value: 1 }).expect(404);
      await http().delete(`${base}/flow/f1`).expect(404);

      expect(store.list).not.toHaveBeenCalled();
      expectNothingWritten(before);
    });

    it('sets a variable of this flow and records the flow id and name with the resource as subject', async () => {
      await http().put('/resources/7/flows/2/variables/flow/x').send({ value: 'on' }).expect(200);

      expect(rows).toContainEqual(expect.objectContaining({ scope: FLOW, key: 'x', flowId: 2, resourceId: null }));
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'flow_variable.set',
          actor: { id: 9, authenticationMethod: 'session' },
          subject: { type: 'resource', id: 7 },
          details: expect.objectContaining({ scope: FLOW, flowId: 2, flowName: 'Alarm', key: 'x' }),
        }),
      );
    });

    it('sets a resource variable from the flow editor, still naming the flow it was changed in', async () => {
      await http().put('/resources/7/flows/2/variables/resource/x').send({ value: 3 }).expect(200);

      expect(rows).toContainEqual(expect.objectContaining({ scope: RESOURCE, key: 'x', resourceId: 7, flowId: null }));
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: { type: 'resource', id: 7 },
          details: expect.objectContaining({ scope: RESOURCE, flowId: 2, flowName: 'Alarm' }),
        }),
      );
    });

    it('deletes only the variable of this flow and records the flow', async () => {
      await http().delete('/resources/7/flows/2/variables/flow/f2').expect(200);
      // f1 belongs to flow 1: the flow 2 route cannot reach it.
      await http().delete('/resources/7/flows/2/variables/flow/f1').expect(200);

      expect(keys(rows)).toEqual(['g', 'r7', 'r8', 'f1', 'f4']);
      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'flow_variable.deleted',
          details: expect.objectContaining({ scope: FLOW, flowId: 2, flowName: 'Alarm', key: 'f2' }),
        }),
      );
    });

    it('answers 400 for a scope that does not exist', async () => {
      const before = [...rows];
      await http().put('/resources/7/flows/2/variables/bogus/x').send({ value: 1 }).expect(400);
      expectNothingWritten(before);
    });
  });

  describe('of a global flow', () => {
    it('lists the global variables and those of this flow, never a resource’s', async () => {
      const { body } = await http().get('/flows/4/variables').expect(200);

      expect(keys(body)).toEqual(['g', 'f4']);
      expect(store.list).toHaveBeenCalledWith({ resourceId: null, flowId: 4 });
    });

    it.each([
      ['an unknown flow', '/flows/99/variables'],
      ['a resource flow', '/flows/1/variables'],
    ])('answers 404 for %s and writes nothing', async (_case, base) => {
      const before = [...rows];

      await http().get(base).expect(404);
      await http().put(`${base}/flow/x`).send({ value: 1 }).expect(404);
      await http().delete(`${base}/flow/f1`).expect(404);

      expectNothingWritten(before);
    });

    it('answers 400 for the resource scope on set and delete and writes nothing', async () => {
      const before = [...rows];

      await http().put('/flows/4/variables/resource/r7').send({ value: 1 }).expect(400);
      await http().delete('/flows/4/variables/resource/r7').expect(400);

      expectNothingWritten(before);
    });

    it('sets a variable of this flow and records the flow as subject with its id and name', async () => {
      await http().put('/flows/4/variables/flow/x').send({ value: true }).expect(200);

      expect(rows).toContainEqual(expect.objectContaining({ scope: FLOW, key: 'x', flowId: 4, resourceId: null }));
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'flow_variable.set',
          subject: { type: 'flow', id: 4 },
          details: expect.objectContaining({ scope: FLOW, flowId: 4, flowName: 'Notify', key: 'x' }),
        }),
      );
    });

    it('sets and deletes a global variable from a global flow, naming that flow', async () => {
      await http().put('/flows/5/variables/global/g').send({ value: 'new' }).expect(200);
      await http().delete('/flows/5/variables/global/g').expect(200);

      expect(rows.some((variable) => variable.key === 'g')).toBe(false);
      expect(audit.record.mock.calls.map(([event]) => [event.action, event.subject, event.details.flowName])).toEqual([
        ['flow_variable.set', { type: 'flow', id: 5 }, 'Report'],
        ['flow_variable.deleted', { type: 'flow', id: 5 }, 'Report'],
      ]);
    });
  });

  describe('of a resource (resources/:resourceId/flow-variables)', () => {
    it('lists the global and resource variables without any flow’s', async () => {
      const { body } = await http().get('/resources/7/flow-variables').expect(200);

      expect(keys(body)).toEqual(['g', 'r7']);
    });

    it('answers 400 for the flow scope on set and delete and writes nothing', async () => {
      const before = [...rows];

      await http().put('/resources/7/flow-variables/flow/f1').send({ value: 1 }).expect(400);
      await http().delete('/resources/7/flow-variables/flow/f1').expect(400);

      expectNothingWritten(before);
    });
  });
});
