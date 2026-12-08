import type { AuthenticatedUser, PluginContext } from '@attraccess/plugins-backend-sdk';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { auditTime, filter, map, merge, type Observable } from 'rxjs';
import { CLUSTER, PROFILE_CATALOGUE } from '../../shared/profiles';
import { MATTER_OPERATIONS } from '../permissions';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { MatterChangeBus, type MatterChange } from './change-bus';
import { endpointIdParamSchema, nodeIdParamSchema } from './schemas';

/** Bursts of changes (a telemetry batch) reach a subscriber as one signal per window. */
export const LIVE_COALESCE_MS = 1000;
/**
 * Battery and alarm changes reach the device list's chips and the Batteries tab at most this often: each signal makes
 * the page read the whole overview again.
 */
export const OVERVIEW_COALESCE_MS = 5000;

/** The clusters of the values the overview shows: the battery's and those of every profile with alarm values. */
export const OVERVIEW_CLUSTERS: ReadonlySet<number> = new Set(
  PROFILE_CATALOGUE.filter(
    (profile) => profile.key === 'battery' || profile.values.some((value) => (value.alarm?.length ?? 0) > 0),
  ).flatMap((profile) => [...profile.clusters.required, ...profile.clusters.anyOf].map((name) => CLUSTER[name])),
);

/**
 * What the overview shows may have changed: a value of a battery or alarm cluster, or a device event (a lock's alarm
 * arrives as one).
 */
const overviewChange = (change: MatterChange) =>
  (change.kind === 'state' && change.clusterId !== undefined && OVERVIEW_CLUSTERS.has(change.clusterId)) ||
  change.kind === 'history';

/**
 * `devices`: the device list changed: its devices, a node's health, or a battery or alarm its chips show (`overview`).
 * `device-state`: the state of an endpoint (`<nodeId>-<endpointId>`) changed. `device-health`: this node's health or
 * history changed. None carries any data.
 */
export type MatterLiveSignal =
  | { changed: 'inventory' | 'overview' }
  | { changed: 'state'; nodeId: string; endpointId: number }
  | { changed: 'health' | 'history'; nodeId: string };

/** The `<nodeId>-<endpointId>` identifier of the `device-state` topic, or null when malformed. */
function endpointOf(identifier: string | undefined): { nodeId: string; endpointId: number } | null {
  const [node, endpoint, ...rest] = (identifier ?? '').split('-');
  const nodeId = nodeIdParamSchema.safeParse(node);
  const endpointId = endpointIdParamSchema.safeParse(endpoint);
  return nodeId.success && endpointId.success && rest.length === 0
    ? { nodeId: nodeId.data, endpointId: endpointId.data }
    : null;
}

const allowed = (user: AuthenticatedUser, keys: readonly string[]) =>
  keys.every((key) => user.effectivePermissions?.has(key));

/**
 * The live topics of the device model. They are "changed" signals only: the frontend refetches through the REST API,
 * which authorizes the read again, so a topic can never reveal more than the matching REST read. Every subscribe and
 * lease renewal is authorized against `MATTER_OPERATIONS`.
 */
@Injectable()
export class MatterLiveUpdatesService implements OnModuleInit, OnModuleDestroy {
  private readonly unregister: (() => void)[] = [];

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterChangeBus) private readonly bus: MatterChangeBus,
  ) {}

  onModuleInit(): void {
    const live = this.context.liveUpdates;
    if (!live) {
      // A host without plugin live updates registers no topic: the page's subscriptions are refused and it polls.
      // Hosts from 2.0.0 (the plugin.json minimum) always have them.
      this.context.logger.warn?.('This host has no plugin live updates; the Matter page refreshes by polling.');
      return;
    }
    this.unregister.push(
      live.register<MatterLiveSignal>({
        topic: 'devices',
        identifier: 'none',
        authorize: (_subscription, user) => {
          if (!allowed(user, MATTER_OPERATIONS.liveDeviceInventory)) throw new ForbiddenException();
        },
        source: () =>
          merge(
            this.signals((change) => change.kind === 'inventory' || change.kind === 'health'),
            this.signals(overviewChange, OVERVIEW_COALESCE_MS, () => ({ changed: 'overview' })),
          ),
      }),
      live.register<MatterLiveSignal>({
        topic: 'device-state',
        identifier: 'required',
        authorize: ({ identifier }, user) => {
          if (!allowed(user, MATTER_OPERATIONS.liveDeviceState)) throw new ForbiddenException();
          if (!endpointOf(identifier)) throw new NotFoundException();
        },
        source: ({ identifier }) => {
          const target = endpointOf(identifier);
          return this.signals(
            (change) =>
              change.kind === 'state' && change.nodeId === target?.nodeId && change.endpointId === target?.endpointId,
          );
        },
      }),
      live.register<MatterLiveSignal>({
        topic: 'device-health',
        identifier: 'required',
        authorize: ({ identifier }, user) => {
          if (!allowed(user, MATTER_OPERATIONS.liveDeviceHealth)) throw new ForbiddenException();
          if (!nodeIdParamSchema.safeParse(identifier).success) throw new NotFoundException();
        },
        source: ({ identifier }) =>
          this.signals(
            (change) => (change.kind === 'health' || change.kind === 'history') && change.nodeId === identifier,
          ),
      }),
    );
  }

  onModuleDestroy(): void {
    for (const remove of this.unregister.splice(0)) remove();
  }

  private signals(
    matches: (change: MatterChange) => boolean,
    windowMs = LIVE_COALESCE_MS,
    signal: (change: MatterChange) => MatterLiveSignal = signalOf,
  ): Observable<{ data: MatterLiveSignal }> {
    return this.bus.changes.pipe(
      filter(matches),
      // Keeps the newest change of the window; a signal means "refetch", so which one it was does not matter.
      auditTime(windowMs),
      map((change) => ({ data: signal(change) })),
    );
  }
}

function signalOf(change: MatterChange): MatterLiveSignal {
  switch (change.kind) {
    case 'inventory':
      return { changed: 'inventory' };
    case 'state':
      return { changed: 'state', nodeId: change.nodeId, endpointId: change.endpointId };
    default:
      return { changed: change.kind, nodeId: change.nodeId };
  }
}
