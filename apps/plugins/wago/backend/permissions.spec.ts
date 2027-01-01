import { type ExecutionContext, ForbiddenException, RequestMethod, type Type } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import {
  AUTH_EXTENSION,
  MCP_EXCLUDE_EXTENSION,
  EffectivePermissionsGuard,
  type AuthenticatedUser,
  type PluginContext,
  type PluginLiveTopic,
} from '@attraccess/plugins-backend-sdk';
import plugin from './plugin';
import { createWagoTestStorage } from './storage/testing';
import { controller } from './wago-service.test-fixture';
import { sessionRow } from './rows.test-utils';
import { WagoLiveUpdatesService } from './wago-live-updates.service';
import { WAGO_PERMISSION } from './permissions';
import type { WagoService } from './controllers/service';
import type { WagoSetupService } from './setup/service';
import type { WagoDiagnosticsService } from './diagnostics/service';
import type { WagoManagedRuntimeService } from './runtime/managed/service';
import type { WagoNetworkChangeService } from './network/service';

const SWAGGER_EXTENSIONS = 'swagger/apiExtension';
const user = (...permissions: string[]) =>
  ({ id: 1, authenticationMethod: 'session', effectivePermissions: new Set(permissions) }) as AuthenticatedUser;
const resourceManager = user('resources.update');
const settingsManager = user('system.settings.manage');

/** Every controller the WAGO plugin registers, read from its module so a new controller is covered automatically. */
const pluginModule = plugin.register({} as PluginContext);
const controllers = (pluginModule.controllers ?? []) as Type[];

/** Every HTTP handler of a controller, including inherited ones, the way Nest's route scanner finds them. */
function handlers(type: Type) {
  const found = new Map<string, (...args: unknown[]) => unknown>();
  for (let proto = type.prototype; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      const value = Object.getOwnPropertyDescriptor(proto, name)?.value;
      if (name === 'constructor' || found.has(name) || typeof value !== 'function') continue;
      if (Reflect.hasMetadata(PATH_METADATA, value)) found.set(name, value);
    }
  }
  return [...found].map(([name, handler]) => ({
    name,
    handler,
    route: `${RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod]} ${Reflect.getMetadata(PATH_METADATA, type)}/${Reflect.getMetadata(PATH_METADATA, handler)}`,
  }));
}

const routes = controllers.flatMap((type) => handlers(type).map((entry) => ({ type, ...entry })));

function authorize(type: Type, handler: (...args: unknown[]) => unknown, as: AuthenticatedUser) {
  const context = {
    getHandler: () => handler,
    getClass: () => type,
    switchToHttp: () => ({ getRequest: () => ({ user: as }) }),
  } as unknown as ExecutionContext;
  return () => new EffectivePermissionsGuard(new Reflector()).canActivate(context);
}

describe('WAGO permissions: resources.update is the only permission', () => {
  it('registers the expected WAGO controllers and finds their handlers', () => {
    expect(controllers.map((type) => type.name).sort()).toEqual(
      [
        'WagoArtifactsController',
        'WagoControllerApi',
        'WagoDiagnosticsController',
        'WagoSetupController',
        'WagoUpdatesController',
      ].sort(),
    );
    for (const type of controllers) expect(handlers(type).length).toBeGreaterThan(0);
  });

  describe.each(routes.map((route) => [`${route.type.name}.${route.name} (${route.route})`, route] as const))(
    '%s',
    (_label, { type, handler }) => {
      it('runs the permission guard', () => {
        const guards = [
          ...(Reflect.getMetadata(GUARDS_METADATA, type) ?? []),
          ...(Reflect.getMetadata(GUARDS_METADATA, handler) ?? []),
        ];
        expect(guards).toContain(EffectivePermissionsGuard);
      });

      it('publishes exactly resources.update as its OpenAPI requirement', () => {
        // The explorer merges the class's extensions into each operation; the method's own key wins.
        const extensions = {
          ...Reflect.getMetadata(SWAGGER_EXTENSIONS, type),
          ...Reflect.getMetadata(SWAGGER_EXTENSIONS, handler),
        };
        expect(extensions[AUTH_EXTENSION]).toEqual({
          all: [WAGO_PERMISSION],
          any: [],
          sessionOnly: false,
        });
      });

      it('admits a resource manager and refuses a system settings manager without resource permissions', () => {
        expect(authorize(type, handler, resourceManager)()).toBe(true);
        expect(authorize(type, handler, user('resources.update', 'system.settings.manage'))()).toBe(true);
        expect(authorize(type, handler, settingsManager)).toThrow(ForbiddenException);
        expect(authorize(type, handler, user())).toThrow(ForbiddenException);
      });
    },
  );

  it('offers no setup endpoint as an MCP tool, for they take the login of a PLC and erase it', () => {
    const setup = controllers.find((type) => type.name === 'WagoSetupController') as Type;
    expect(Reflect.getMetadata(SWAGGER_EXTENSIONS, setup)?.[MCP_EXCLUDE_EXTENSION]).toMatchObject({
      reason: expect.any(String),
    });
  });

  it('authorizes every live-update channel for resource managers only', async () => {
    expect(pluginModule.providers).toContain(WagoLiveUpdatesService);
    const topics = new Map<string, PluginLiveTopic>();
    const test = createWagoTestStorage();
    await test.tables.controllers.insert(controller());
    await test.tables.commissioningSessions.insert(sessionRow({ id: 1 }));
    const context = {
      liveUpdates: { register: (topic: PluginLiveTopic) => (topics.set(topic.topic, topic), () => undefined) },
      storage: test.storage,
      persistence: test.persistence,
    } as unknown as PluginContext;
    new WagoLiveUpdatesService(
      context,
      {} as WagoService,
      {} as WagoSetupService,
      {} as WagoDiagnosticsService,
      {} as WagoManagedRuntimeService,
      {} as WagoNetworkChangeService,
    ).onModuleInit();
    // Pinned so a dropped or renamed channel is noticed; a new channel must be added here (and is then checked below).
    expect([...topics.keys()].sort()).toEqual([
      'configuration-baseline',
      'configuration-revisions',
      'controllers',
      'diagnostics',
      'network-change',
      'runtime-update',
      'setup',
      'setups',
    ]);

    for (const [name, topic] of topics) {
      // Stored controller 1 and session 1 exist; revision channels address `<controller>:<offset>`.
      const identifiers = topic.identifier === 'none' ? [undefined] : ['1', '1:0'];
      const outcomes = await Promise.allSettled(
        identifiers.map((identifier) => topic.authorize({ topic: name, identifier }, resourceManager)),
      );
      expect({ name, admitted: outcomes.some((outcome) => outcome.status === 'fulfilled') }).toEqual({
        name,
        admitted: true,
      });
      for (const identifier of identifiers) {
        await expect(topic.authorize({ topic: name, identifier }, settingsManager)).rejects.toThrow(ForbiddenException);
      }
    }
  });
});
