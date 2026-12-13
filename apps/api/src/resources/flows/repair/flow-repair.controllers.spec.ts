import { DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import supertest from 'supertest';
import { ResourceListVisibilityService } from '../../visibility/resource-list-visibility.service';
import { flowsOfResource, GLOBAL_FLOWS } from '../named-flows.service';
import { FlowDocumentValidatorService } from './flow-document-validator.service';
import { FlowRepairService } from './flow-repair.service';
import { GlobalFlowRepairController } from './global-flow-repair.controller';
import { ResourceFlowRepairController } from './resource-flow-repair.controller';

const scopes = [
  { base: '/resources/7/flows', owner: flowsOfResource(7), seesHiddenResource: true },
  { base: '/flows', owner: GLOBAL_FLOWS, seesHiddenResource: false },
];

const routes = scopes.flatMap(({ base }) => [
  { method: 'post' as const, path: `${base}/validate`, body: { document: '{}' } },
  { method: 'post' as const, path: `${base}/repair-prompt`, body: { document: '{}', problems: [] } },
  { method: 'get' as const, path: `${base}/5/repair`, body: undefined },
  { method: 'delete' as const, path: `${base}/5/repair`, body: undefined },
]);

describe('flow repair routes', () => {
  const permissions = new Set<string>();
  const repairs = {
    get: jest.fn().mockResolvedValue({ document: '{}', problems: [] }),
    discard: jest.fn().mockResolvedValue(undefined),
    prompt: jest.fn().mockResolvedValue('Repair this'),
  };
  const validator = { validate: jest.fn().mockResolvedValue({ canvas: null, document: '', problems: [] }) };
  const visibility = {
    canSee: jest.fn().mockResolvedValue(false),
    filterVisible: jest.fn(async (_user: unknown, ids: number[]) => ids),
  };
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceFlowRepairController, GlobalFlowRepairController],
      providers: [
        { provide: FlowRepairService, useValue: repairs },
        { provide: FlowDocumentValidatorService, useValue: validator },
        { provide: ResourceListVisibilityService, useValue: visibility },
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
    visibility.canSee.mockResolvedValue(true);
  });

  const send = ({ method, path, body }: (typeof routes)[number]) => {
    const request = supertest(app.getHttpServer())[method](path);
    return body ? request.send(body) : request;
  };

  it.each(routes)('$method $path needs resources.update', async (route) => {
    permissions.add('resources.read');
    await send(route).expect(403);
    for (const mock of [...Object.values(repairs), validator.validate]) {
      expect(mock).not.toHaveBeenCalled();
    }
    permissions.add('resources.update');
    await send(route).expect(200);
  });

  it.each(scopes)('$base hands its flows and the signed-in user on', async ({ base, owner, seesHiddenResource }) => {
    permissions.add('resources.update');
    const http = supertest(app.getHttpServer());
    await http.post(`${base}/validate`).send({ document: '{}', flowId: 5 }).expect(200);
    const prompt = await http.post(`${base}/repair-prompt`).send({ document: '{}', problems: [] }).expect(200);
    await http.get(`${base}/5/repair`).expect(200);
    await http.delete(`${base}/5/repair`).expect(200);

    expect(prompt.body).toEqual({ prompt: 'Repair this' });
    expect(repairs.get).toHaveBeenCalledWith(owner, 5);
    expect(repairs.discard).toHaveBeenCalledWith(owner, 5, { id: 9, authenticationMethod: 'session' });
    expect(validator.validate).toHaveBeenCalledWith('{}', expect.objectContaining({ owner, flowId: 5 }));

    visibility.canSee.mockResolvedValue(false);
    expect(await validator.validate.mock.calls[0][1].canSeeResource(3)).toBe(seesHiddenResource);
  });
});
