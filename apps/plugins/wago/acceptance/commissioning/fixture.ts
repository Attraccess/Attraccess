/**
 * The setup API over a loopback server: real controller, service and bundled runtime, a fixture CC100. A spec mocks the
 * device transports and the network search (see `setup.test-utils`) before using it.
 */
import 'reflect-metadata';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import type { NextFunction, Request, Response } from 'express';
import { WagoRuntimeArtifactCatalog } from '../../backend/runtime/artifacts/catalog';
import { WagoSetupController } from '../../backend/setup/controller';
import { WagoSetupService } from '../../backend/setup/service';
import { controller, resetController, setupWorld } from '../../backend/setup/setup.test-utils';
import { releaseFixture } from './release-fixture';

export async function commissioningFixture() {
  const directory = await mkdtemp(join(tmpdir(), 'wago-commissioning-acceptance-'));
  const release = releaseFixture().release('0.1.0');
  const catalog = new WagoRuntimeArtifactCatalog(join(directory, 'catalog'));
  let app: INestApplication | undefined;
  let service: WagoSetupService | undefined;

  async function close() {
    service?.onModuleDestroy();
    try {
      await app?.close();
    } finally {
      await catalog.onModuleDestroy();
      await rm(directory, { recursive: true, force: true });
    }
  }

  try {
    await catalog.import({ bundle: Readable.from([release.bundle]), checksum: Readable.from([release.checksum]) });
    resetController();
    let world = setupWorld();
    const boot = () => {
      const booted = new WagoSetupService(
        world.context as never,
        world.wago as never,
        world.managed as never,
        catalog as never,
      );
      booted.onApplicationBootstrap();
      return booted;
    };
    service = boot();
    /** The controller under test asks for the current service, so a reset swaps in a fresh one. */
    const current = new Proxy({} as WagoSetupService, {
      get: (_target, property) => {
        const value = Reflect.get(service as WagoSetupService, property) as unknown;
        return typeof value === 'function' ? value.bind(service) : value;
      },
    });
    const module = await Test.createTestingModule({
      controllers: [WagoSetupController],
      providers: [{ provide: WagoSetupService, useValue: current }],
    })
      .overrideGuard(DualAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    app.use((req: Request, _res: Response, next: NextFunction) => {
      Object.assign(req, { user: { id: 42, effectivePermissions: new Set(['resources.update']) } });
      next();
    });
    /** Browser tests steer the fixture CC100 through these. */
    app.use('/fixture', (req: Request, res: Response) => {
      if (req.method !== 'POST') return res.sendStatus(405);
      if (req.path === '/reset') {
        service?.onModuleDestroy();
        resetController();
        world = setupWorld();
        service = boot();
      } else if (req.path === '/own-password') controller.rootPasswords = ['fixture-password'];
      else if (req.path === '/hold') controller.live = false;
      else if (req.path === '/release') controller.live = true;
      else if (req.path === '/fail-preparation')
        controller.failOn = {
          contains: 'runtime-version=0',
          output: 'WAGO_SETUP_FAIL=docker-start-timeout',
          exitCode: 1,
        };
      else return res.sendStatus(404);
      return res.json({ fixture: true });
    });
    await app.listen(0, '127.0.0.1');
    return { app, url: await app.getUrl(), world: () => world, controller, release, close };
  } catch (error) {
    await close();
    throw error;
  }
}
