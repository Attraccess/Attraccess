import { DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import { ExecutionContext, INestApplication, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { of } from 'rxjs';
import supertest from 'supertest';
import { SseInstrumentation } from '../../metrics/instrumentation/sse/sse.helper';
import { ResourceListVisibilityService } from '../visibility/resource-list-visibility.service';
import { GlobalFlowLogsController } from './global-flow-logs.controller';
import { FlowLogRecorderService } from './logs/flow-log-recorder.service';
import { GLOBAL_FLOWS, NamedFlowsService } from './named-flows.service';
import { ResourceFlowLogsController } from './resource-flow-logs.controller';

const log = (flowId: number, resourceId: number | null) => ({
  id: flowId,
  flowRunId: 'run',
  nodeId: 'n',
  flowId,
  resourceId,
  type: 'node.processing.started',
  createdAt: new Date(0),
});

describe('flow log routes', () => {
  const permissions = new Set<string>();
  const flows = {
    list: jest.fn(),
    get: jest.fn(),
  };
  const flowLogs = {
    getLogs: jest.fn(),
    getStatus: jest.fn().mockReturnValue({ isRecording: false, startedAt: null, expiresAt: null }),
    keepAlive: jest.fn().mockReturnValue({ isRecording: true }),
    subjectFor: jest.fn(),
    releaseSubject: jest.fn(),
  };
  // A finite stream so the live log request ends.
  const sse = { wrap: jest.fn(() => of({ data: { keepalive: true } })) };
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceFlowLogsController, GlobalFlowLogsController],
      providers: [
        { provide: NamedFlowsService, useValue: flows },
        { provide: FlowLogRecorderService, useValue: flowLogs },
        { provide: SseInstrumentation, useValue: sse },
        { provide: ResourceListVisibilityService, useValue: { canSee: jest.fn(async () => true) } },
      ],
    })
      .overrideGuard(DualAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          context.switchToHttp().getRequest().user = { id: 9, effectivePermissions: permissions };
          return true;
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.clearAllMocks();
    permissions.clear();
    permissions.add('resources.update');
    flows.list.mockResolvedValue([
      { id: 1, name: 'Main flow' },
      { id: 2, name: 'Alarm' },
    ]);
    flows.get.mockImplementation(async (_owner, flowId: number) => {
      if (flowId > 2) throw new NotFoundException();
      return { id: flowId };
    });
    flowLogs.getLogs.mockReturnValue({ recording: { isRecording: true }, logs: [log(1, 7), log(2, 7)] });
  });

  const get = (path: string) => supertest(app.getHttpServer()).get(path);

  describe.each([
    ['resource 7', '/resources/7/flows/logs', { resourceId: 7 }],
    ['the global flows', '/flows/logs', { resourceId: null }],
  ])('%s', (_name, base, owner) => {
    it('is forbidden without resources.update and then touches nothing', async () => {
      permissions.clear();
      permissions.add('resources.read');
      await get(base).expect(403);
      await get(`${base}/recording`).expect(403);
      await supertest(app.getHttpServer()).post(`${base}/recording/keep-alive`).expect(403);
      await get(`${base}/live`).expect(403);
      expect(flowLogs.getLogs).not.toHaveBeenCalled();
      expect(flowLogs.keepAlive).not.toHaveBeenCalled();
      expect(sse.wrap).not.toHaveBeenCalled();
    });

    it('returns the logs of all flows, each with its flow name', async () => {
      const { body } = await get(base).expect(200);

      expect(flowLogs.getLogs).toHaveBeenCalledWith(owner, undefined);
      expect(body.logs.map((entry: { flowId: number; flowName: string }) => [entry.flowId, entry.flowName])).toEqual([
        [1, 'Main flow'],
        [2, 'Alarm'],
      ]);
    });

    it('narrows the logs to the flows asked for and answers 404 for a flow that is not the owner’s', async () => {
      await get(`${base}?flowId=2&flowId=1`).expect(200);
      expect(flowLogs.getLogs).toHaveBeenCalledWith(owner, [2, 1]);

      await get(`${base}?flowId=9`).expect(404);
      await get(`${base}?flowId=abc`).expect(400);
    });

    it('starts a recording for all flows with the keep-alive and never by reading', async () => {
      await get(`${base}/recording`).expect(200);
      await get(base).expect(200);
      expect(flowLogs.keepAlive).not.toHaveBeenCalled();

      await supertest(app.getHttpServer()).post(`${base}/recording/keep-alive`).expect(201);
      expect(flowLogs.keepAlive).toHaveBeenCalledWith(owner);
    });
  });

  describe('flows/:flowId/logs of the global flows (kept for older clients)', () => {
    it('narrows the logs to that flow and answers 404 for an unknown one', async () => {
      await get('/flows/2/logs').expect(200);
      expect(flowLogs.getLogs).toHaveBeenCalledWith({ resourceId: null }, [2]);

      await get('/flows/9/logs').expect(404);
    });

    it('keeps the recording alive for all global flows after checking the flow, and not for an unknown flow', async () => {
      await supertest(app.getHttpServer()).post('/flows/2/logs/recording/keep-alive').expect(201);
      expect(flows.get).toHaveBeenCalledWith(GLOBAL_FLOWS, 2);
      expect(flowLogs.keepAlive).toHaveBeenCalledWith({ resourceId: null });

      flowLogs.keepAlive.mockClear();
      await supertest(app.getHttpServer()).post('/flows/9/logs/recording/keep-alive').expect(404);
      expect(flowLogs.keepAlive).not.toHaveBeenCalled();
    });
  });
});
