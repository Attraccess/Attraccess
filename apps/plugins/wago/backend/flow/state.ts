import { type PluginMqttSubscription, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { openWagoStorage, type WagoControllerRow, type WagoStorage } from '../storage';
import { type WagoConfigurationRevision } from '../configuration/revision.entity';

import { Inject } from '@nestjs/common';

import { WagoService } from '../controllers/service';

import { type WagoConfigurationSnapshot } from '../configuration/model';

import { PLUGIN_CONTEXT } from './model';

import { CachedState, Waiter, OperationalStream, NodeKind } from './model';

import { type WagoOperationalMessage } from '../protocol/index';

export abstract class WagoFlowServiceState {
  constructor(
    @Inject(PLUGIN_CONTEXT) protected readonly context: PluginContext,
    @Inject(WagoService) protected readonly wago?: WagoService,
  ) {}

  protected readonly cache = new Map<string, CachedState>();

  protected controllerByHardwareId = new Map<string, { controller: WagoControllerRow; serverId: number }>();

  protected readonly streams = new Map<number, OperationalStream>();

  protected readonly offlineControllers = new Set<number>();

  protected readonly unavailableHardware = new Set<number>();

  protected readonly unavailableConfiguration = new Set<number>();

  protected readonly appliedConfigurations = new Map<number, { revision: number; contentHash: string }>();

  protected readonly channelCache = new Map<number, WagoConfigurationSnapshot['logicalChannels']>();

  /** IDs of the disabled channels in `channelCache`, kept in step with it so reads need no scan. */
  protected readonly disabledChannelCache = new Map<number, Set<string>>();

  protected readonly waiters = new Set<Waiter>();

  protected readonly waitersByKey = new Map<string, Set<Waiter>>();

  protected readonly subscriptions: PluginMqttSubscription[] = [];

  protected readonly dispatches: Array<{ state: CachedState; previous?: CachedState }> = [];

  protected readonly lastDispatchAtByNode = new Map<string, number>();

  /**
   * The last state value or fault dispatched per cache key, to drop the unchanged repeats of fast heartbeats. Pruned
   * together with `cache`.
   */
  protected readonly dispatchedStates = new Map<string, { value: unknown; streamId: string; at: number }>();

  protected dispatching = false;

  protected messageQueue: Promise<void> = Promise.resolve();

  protected refreshTimer: ReturnType<typeof setInterval> | null = null;

  // Plugin registration precedes the host storage; open the tables only when used.
  protected get controllers(): WagoStorage['controllers'] {
    return openWagoStorage(this.context).controllers;
  }

  protected get revisions(): WagoStorage['configurationRevisions'] {
    return openWagoStorage(this.context).configurationRevisions;
  }

  protected get settings(): WagoStorage['settings'] {
    return openWagoStorage(this.context).settings;
  }

  abstract onModuleInit(): Promise<void>;

  abstract onModuleDestroy(): void;

  abstract refresh(): Promise<void>;

  abstract resolveConfigSchema(
    config: Record<string, unknown>,
    kind: NodeKind,
    validationContext?: Map<string, unknown>,
    previewOnly?: boolean,
  ): Promise<Record<string, unknown>>;

  protected abstract cached<T>(context: Map<string, unknown>, key: string, load: () => Promise<T>): Promise<T>;

  abstract validateConfig(
    config: Record<string, unknown>,
    kind: NodeKind,
    context?: Map<string, unknown>,
  ): Promise<{ field: string; message: string }[]>;

  abstract read(config: Record<string, unknown>): CachedState | null;

  abstract wait(config: Record<string, unknown>): Promise<CachedState | null>;

  protected abstract onMessage(serverId: number, prefix: string, topic: string, payload: Buffer): Promise<void>;

  protected abstract processMessage(serverId: number, prefix: string, topic: string, payload: Buffer): Promise<void>;

  protected abstract admitEvent(
    controller: WagoControllerRow,
    event: WagoOperationalMessage,
    eventTime: number,
  ): OperationalStream | undefined;

  protected abstract applyState(
    controller: WagoControllerRow,
    event: Extract<WagoOperationalMessage, { category: 'state' }>,
    eventTime: number,
    stream: OperationalStream,
    channels: WagoConfigurationSnapshot['logicalChannels'],
  ): void;

  protected abstract store(
    controller: WagoControllerRow,
    channelId: string,
    event: WagoOperationalMessage,
    value: unknown,
  ): void;

  protected abstract channels(controllerId: number): Promise<WagoConfigurationSnapshot['logicalChannels']>;

  protected abstract loadLatestAppliedRevisions(controllerIds: number[]): Promise<WagoConfigurationRevision[]>;

  protected abstract cacheChannels(revision: WagoConfigurationRevision): WagoConfigurationSnapshot['logicalChannels'];

  protected abstract cacheKey(controllerId: number, channelId: string, category: string): string;

  protected abstract categories(channel?: WagoConfigurationSnapshot['logicalChannels'][number]): string[];

  protected abstract readCategories(channel?: WagoConfigurationSnapshot['logicalChannels'][number]): string[];

  protected abstract matchesEvent(
    config: Record<string, unknown>,
    nodeId: string,
    state: CachedState,
    previous?: CachedState,
  ): boolean;

  protected abstract matchesCondition(state: CachedState, config: Record<string, unknown>): boolean;

  protected abstract freshness(state: CachedState): {
    stale: boolean;
    offline: boolean;
    connectionStale: boolean;
    available: boolean;
  };

  abstract payload(state: CachedState): {
    stale: boolean;
    offline: boolean;
    connectionStale: boolean;
    available: boolean;
    controllerId: number;
    hardwareId: string;
    channelId: string;
    category: WagoOperationalMessage['category'];
    value: unknown;
    timestamp: string;
    sequence: number;
    streamId: string;
    unit?: string;
    kind?: 'live' | 'cumulative';
    revision?: number | null;
    contentHash?: string | null;
    receivedAt: number;
    invalidated?: boolean;
  };

  protected abstract dispatch(): Promise<void>;
}
