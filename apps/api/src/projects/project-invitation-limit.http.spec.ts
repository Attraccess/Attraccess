import { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthenticatedRequest, DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import request from 'supertest';
import { FileStorageService } from '../common/services/file-storage.service';
import { TooManyAuthAttemptsException } from '../users-and-auth/rate-limiting/exceptions';
import { ProjectAccessService } from './project-access.service';
import { ProjectUsageService } from './project-usage.service';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

/** The limits themselves are covered in `projects.service.spec.ts`; this is the answer over HTTP. */
describe('project invitation limit (HTTP)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const refuse = async () => {
      throw new TooManyAuthAttemptsException(1234);
    };
    const signIn = {
      canActivate: (context: ExecutionContext) => {
        context.switchToHttp().getRequest<AuthenticatedRequest>().user = { id: 5 } as AuthenticatedRequest['user'];
        return true;
      },
    };
    const module = await Test.createTestingModule({
      controllers: [ProjectsController],
      providers: [
        {
          provide: ProjectsService,
          useValue: { createProjectInvitation: refuse, resendProjectInvitation: refuse },
        },
        { provide: FileStorageService, useValue: {} },
        { provide: ProjectUsageService, useValue: {} },
        { provide: ProjectAccessService, useValue: {} },
      ],
    })
      .overrideGuard(DualAuthGuard)
      .useValue(signIn)
      .compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterEach(() => app?.close());

  it.each(['invitations', 'invitations/7/resend'])('answers POST %s with 429 and Retry-After', async (path) => {
    const response = await request(app.getHttpServer()).post(`/projects/3/${path}`).send({ invitedUserId: 9 });

    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBe('1234');
    expect(response.body).toEqual({ statusCode: 429, message: 'TooManyAuthAttempts', retryAfterSeconds: 1234 });
  });
});
