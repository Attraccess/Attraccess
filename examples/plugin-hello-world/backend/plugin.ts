// Hello World example backend plugin.
//
// Demonstrates the three core backend capabilities a real plugin needs:
//   1. A NestJS controller that adds a REST endpoint to the host API.
//   2. A service that reads host data through the neutral hostData lookups.
//   3. A handler subscribed to a typed host SystemEvent.
//
// It is built in isolation (own bundler, own node_modules resolution) exactly
// like a third-party plugin would be — see ../build.mjs and ../README.md.
//
// The host provides the SDK at runtime (build.mjs marks it external), so the
// plugin shares the host's sign-in guard instead of carrying its own copy.
import { Auth } from '@attraccess/plugins-backend-sdk';
import type { PluginBackendModule, PluginContext, SystemEvent } from '@attraccess/plugins-backend-sdk';
import { Controller, DynamicModule, Get, Inject, Injectable, OnModuleInit } from '@nestjs/common';

/**
 * The injection token the host uses to hand each plugin its PluginContext.
 * `Symbol.for()` resolves against the process-global registry, so this is the
 * exact same symbol the host registers.
 */
const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

/**
 * Typed host SystemEvent this plugin subscribes to. `SystemEvent` is imported as
 * a TYPE only (erased at build time); the enum value is supplied as a string
 * literal cast.
 * Subscribing requires the `LISTEN_EVENTS` permission declared in plugin.json.
 */
const RESOURCE_USAGE_STARTED = 'RESOURCE_USAGE_STARTED' as SystemEvent;

@Injectable()
class HelloWorldService implements OnModuleInit {
  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  // Subscribe to a typed host event once the plugin's module is initialised.
  // Handler errors are isolated by the host and never break the core flow.
  onModuleInit(): void {
    this.context.onEvent(RESOURCE_USAGE_STARTED, ({ resource, user }) => {
      this.context.logger.log(`Resource ${resource.id} usage started by user ${user.id} — hello!`);
      return this.context.flows.trigger(
        'plugin.plugin-hello-world.usage-started',
        (config) => config.userId === user.id,
        { resource: { id: resource.id }, user: { id: user.id, username: user.username } },
      );
    });

    // MQTT is optional here and slow to fail when the broker cannot be reached. Started without awaiting it, it
    // neither delays the API's startup nor, by throwing from onModuleInit, disables the whole plugin.
    void this.greetOverMqtt();
  }

  private async greetOverMqtt(): Promise<void> {
    try {
      await this.context.mqtt.subscribe(1, 'hello-world/ping', ({ payload }) => {
        this.context.logger.log(`Received MQTT greeting: ${payload.toString()}`);
      });
      await this.context.mqtt.publish(1, 'hello-world/ping', 'Hello from the plugin!');
    } catch (error) {
      this.context.logger.warn(`MQTT server 1 is not usable, so there is no greeting: ${(error as Error).message}`);
    }
  }

  // Read host data through the neutral `hostData` lookups: no repository, no entity, no database engine in
  // sight. The call is gated behind the READ_USERS permission.
  async greetUsers(): Promise<string[]> {
    const names = await this.context.hostData.users.getDisplayNames([1, 2, 3, 4, 5]);
    return [...names.values()].map((name) => `Hello, ${name}!`);
  }
}

// A controller is mounted into the host's router, so this adds
// `GET /hello-world/greetings` to the Attraccess API.
//
// The host has no global sign-in check: a route without `@Auth()` (or `@AuthAny()`,
// `@SessionAuth()`) answers everybody who can reach the server. This one returns
// user names, so it needs a sign-in. On the class it covers every route.
@Auth()
@Controller('hello-world')
class HelloWorldController {
  // Inject by an EXPLICIT token. esbuild (used by build.mjs) does not emit
  // `emitDecoratorMetadata`, so Nest cannot infer constructor types for
  // injection — without `@Inject(...)` the dependency resolves to undefined at
  // runtime. Real plugins built with esbuild must always inject by explicit token.
  constructor(@Inject(HelloWorldService) private readonly service: HelloWorldService) {}

  @Get('greetings')
  async greetings(): Promise<{ greetings: string[] }> {
    return { greetings: await this.service.greetUsers() };
  }
}

// The host imports the DynamicModule returned by register() into its DI graph.
class HelloWorldPluginModule {}

const plugin: PluginBackendModule = {
  flowNodes: [
    {
      type: 'plugin.plugin-hello-world.usage-started',
      label: 'Hello World usage started',
      description: 'Starts when the configured user starts using a resource.',
      configSchema: {
        type: 'object',
        properties: { userId: { type: 'number', title: 'User ID' } },
        required: ['userId'],
      },
      inputs: [],
      outputs: ['output'],
      isInput: true,
    },
  ],
  register(context: PluginContext): DynamicModule {
    return {
      module: HelloWorldPluginModule,
      controllers: [HelloWorldController],
      providers: [{ provide: PLUGIN_CONTEXT, useValue: context }, HelloWorldService],
    };
  },
};

export default plugin;
