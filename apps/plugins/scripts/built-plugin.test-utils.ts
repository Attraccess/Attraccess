// Runs a plugin backend as it is shipped: built with esbuild-backend.mjs. Other specs go through ts-jest, which emits
// decorator metadata itself and so cannot tell whether the bundle carries the DTO classes of the request bodies.
import { ValidationPipe, type INestApplication, type Type } from '@nestjs/common';
import { GUARDS_METADATA, INTERCEPTORS_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { Test } from '@nestjs/testing';
import type { PluginBackendModule, PluginContext } from '@attraccess/plugins-backend-sdk';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/** `tsconfig` as the plugin's `build-backend` passes it, when the backend bundles workspace libraries. */
export async function loadBuiltPlugin(entry: string, tsconfig?: string): Promise<PluginBackendModule> {
  const directory = await mkdtemp(join(tmpdir(), 'built-plugin-'));
  try {
    const bundle = join(directory, 'dist', 'index.js');
    const options = ['--entry', entry, '--outfile', bundle, ...(tsconfig ? ['--tsconfig', tsconfig] : [])];
    execFileSync(process.execPath, [resolve(__dirname, 'esbuild-backend.mjs'), ...options]);
    const module = { exports: {} as { default: PluginBackendModule } };
    // `new Function`, not `vm`: the bundle needs Jest's `Reflect`, which carries the host's metadata API.
    const load = new Function(
      'require',
      'module',
      'exports',
      '__filename',
      '__dirname',
      await readFile(bundle, 'utf8'),
    );
    load(require, module, module.exports, bundle, dirname(bundle));
    return module.exports.default;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const handlersOf = (controller: Type<object>) =>
  Object.getOwnPropertyNames(controller.prototype).filter((name) => name !== 'constructor');

/** `Controller.handler` of every route with a body, with the name of its DTO class, or null when it has none. */
export function bodyClasses(controllers: Type<object>[]): Record<string, string | null> {
  const classes: Record<string, string | null> = {};
  for (const controller of controllers) {
    for (const handler of handlersOf(controller)) {
      const parameters = Object.keys(Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, handler) ?? {});
      const body = parameters.map((key) => key.split(':')).find(([type]) => Number(type) === RouteParamtypes.BODY);
      if (!body) continue;
      const types = Reflect.getMetadata('design:paramtypes', controller.prototype, handler);
      classes[`${controller.name}.${handler}`] = types?.[Number(body[1])]?.name ?? null;
    }
  }
  return classes;
}

export interface BuiltPluginApp {
  app: INestApplication;
  controllers: Type<object>[];
  /** Stands in for all services of the plugin: called with the method name, then the arguments. */
  service: jest.Mock;
  /** What Nest warned about while booting, such as a handler it has no parameter types of. */
  warnings: string[];
}

/** The routes of a built plugin behind the validation of the host, without its access checks and with mocked services. */
export async function bootBuiltPlugin(entry: string, tsconfig?: string): Promise<BuiltPluginApp> {
  const plugin = await loadBuiltPlugin(entry, tsconfig);
  const controllers = plugin.register({} as PluginContext).controllers as Type<object>[];
  for (const controller of controllers) {
    const routes = handlersOf(controller).map((name) => Reflect.get(controller.prototype, name) as unknown);
    for (const target of [controller, ...routes.filter((route) => typeof route === 'function')]) {
      Reflect.deleteMetadata(GUARDS_METADATA, target as object);
      Reflect.deleteMetadata(INTERCEPTORS_METADATA, target as object);
    }
  }
  const service = jest.fn();
  const isLifecycleHook = (name: string) => /^(on|before)[A-Z]/.test(name) || name === 'then';
  const services = new Proxy(
    {},
    {
      get: (_target, name) =>
        typeof name !== 'string' || isLifecycleHook(name)
          ? undefined
          : (...args: unknown[]) => service(name, ...args) as unknown,
    },
  );
  const module = await Test.createTestingModule({ controllers })
    .useMocker(() => services)
    .compile();
  const app = module.createNestApplication();
  app.use((request: { user?: object }, _response: unknown, next: () => void) => {
    request.user = { id: 7 };
    next();
  });
  const warnings: string[] = [];
  app.useLogger({
    log: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    verbose: jest.fn(),
    warn: (message: unknown) => warnings.push(String(message)),
  });
  // The options of apps/api/src/main.bootstrap.ts; dto-metadata.test.mjs fails when those change.
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }),
  );
  await app.init();
  return { app, controllers, service, warnings };
}
