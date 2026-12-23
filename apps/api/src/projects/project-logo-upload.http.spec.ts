import { ExecutionContext, INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AuthenticatedRequest, DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { FileStorageService } from '../common/services/file-storage.service';
import { SERVER_SETTINGS_DEFAULTS, useServerSettings } from '../settings/server-settings';
import type { CreateProjectDto } from './dto/create.dto';
import { ProjectAccessService } from './project-access.service';
import { ProjectUsageService } from './project-usage.service';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

const USER_ID = 5;
const PROJECT_ID = 1;
const HTML = Buffer.from('<!doctype html><html><body><script>alert(document.domain)</script></body></html>');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(document.domain)"><rect/></svg>');

/** Project logo upload over HTTP: the multipart limits and the decoder decide what is stored, not the client. */
describe('project logo upload (HTTP)', () => {
  let app: INestApplication;
  let root: string;
  let png: Buffer;

  const signIn = {
    canActivate: (context: ExecutionContext) => {
      const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
      if (!req.headers['x-test-user']) throw new UnauthorizedException();
      req.user = { id: Number(req.headers['x-test-user']) } as unknown as AuthenticatedRequest['user'];
      return true;
    },
  };

  const storedLogos = () => {
    const directory = path.join(root, 'cdn', 'projects', String(PROJECT_ID));
    return fs.existsSync(directory) ? fs.readdirSync(directory) : [];
  };

  beforeAll(async () => {
    png = await sharp({
      create: { width: 8, height: 8, channels: 4, background: { r: 0, g: 128, b: 255, alpha: 0.5 } },
    })
      .png()
      .toBuffer();
  });

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'project-logo-'));
    const config = {
      get: () => ({
        root,
        allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        cdn: { root: path.join(root, 'cdn'), serveRoot: '/cdn' },
      }),
    };
    const storage = new FileStorageService(config as unknown as ConfigService);
    // The service's logo step, without the database: the stored name becomes the project's logo.
    let created: unknown;
    const projects = {
      create: async (_userId: number, data: CreateProjectDto) =>
        (created = {
          id: PROJECT_ID,
          name: data.name,
          logo: data.logo ? await storage.saveFile(data.logo, `projects/${PROJECT_ID}`) : null,
        }),
    };
    const module = await Test.createTestingModule({
      controllers: [ProjectsController],
      providers: [
        { provide: ProjectsService, useValue: projects },
        { provide: FileStorageService, useValue: storage },
        { provide: ProjectUsageService, useValue: {} },
        { provide: ProjectAccessService, useValue: { getAccessOrThrow: async () => created } },
        { provide: DualAuthGuard, useValue: signIn },
      ],
    })
      .overrideGuard(DualAuthGuard)
      .useValue(signIn)
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();
  });

  afterEach(async () => {
    useServerSettings(SERVER_SETTINGS_DEFAULTS);
    await app?.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const createProject = () =>
    request(app.getHttpServer()).post('/projects').set('x-test-user', String(USER_ID)).field('name', 'Laser cutter');

  it.each([
    ['an HTML page', HTML, 'x.html'],
    ['an SVG image', SVG, 'x.svg'],
    ['XML', Buffer.from('<?xml version="1.0"?><a/>'), 'x.xml'],
  ])('refuses %s declared as a PNG and stores nothing', async (_label, bytes, filename) => {
    const res = await createProject().attach('logo', bytes, { filename, contentType: 'image/png' }).expect(400);

    expect(res.body.message).toBe('FileUploadValidationError');
    expect(storedLogos()).toEqual([]);
  });

  it('stores a real PNG re-encoded with the .png extension, whatever the client called it', async () => {
    const res = await createProject().attach('logo', png, { filename: 'x.html', contentType: 'image/png' }).expect(201);

    const [stored] = storedLogos();
    expect(stored).toMatch(/\.png$/);
    expect(res.body.logo).toBe(`/cdn/projects/${PROJECT_ID}/${stored}`);
    const meta = await sharp(
      fs.readFileSync(path.join(root, 'cdn', 'projects', String(PROJECT_ID), stored)),
    ).metadata();
    expect(meta).toMatchObject({ format: 'png', hasAlpha: true });
  });

  it('refuses a second file in one request', async () => {
    const res = await createProject()
      .attach('logo', png, { filename: 'a.png', contentType: 'image/png' })
      .attach('logo', png, { filename: 'b.png', contentType: 'image/png' })
      .expect(400);

    // Only the `files: 1` limit gives this reason; without it multer answers "Unexpected field".
    expect(res.body.message).toBe('Too many files');
    expect(storedLogos()).toEqual([]);
  });

  it('cuts off a file larger than the upload limit with 413', async () => {
    const tooLarge = Buffer.alloc(SERVER_SETTINGS_DEFAULTS.maxFileSizeBytes + 1);

    await createProject().attach('logo', tooLarge, { filename: 'big.png', contentType: 'image/png' }).expect(413);

    expect(storedLogos()).toEqual([]);
  });

  it('follows a changed upload limit without a restart', async () => {
    const upload = (bytes: number) =>
      createProject().attach('logo', Buffer.concat([png, Buffer.alloc(bytes)]), { filename: 'a.png' });

    // A setting can hold a fraction of a byte (moved from a variable).
    useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, maxFileSizeBytes: 1024.5 });
    await upload(2048).expect(413);
    useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, maxFileSizeBytes: 12 * 1024 * 1024 });
    await upload(SERVER_SETTINGS_DEFAULTS.maxFileSizeBytes + 1).expect(201);
  });
});
