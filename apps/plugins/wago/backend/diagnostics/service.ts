import { Auth, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Inject, Injectable, NotFoundException, Param, ParseIntPipe } from '@nestjs/common';
import type { WagoDiagnostics } from '../../diagnostics-types';
import { configurationHash, validateSnapshot, type WagoConfigurationSnapshot } from '../configuration/model';
import { freshness } from './store';
import { FAST_STALE_AFTER_MS, STALE_AFTER_MS } from '../controllers/presence';
import { observeConnection } from './connectivity';
import { safeValidationSummaries } from './validation';
import { WagoConfigurationDraft } from '../configuration/draft.entity';
import { WagoConfigurationRevision } from '../configuration/revision.entity';
import { openWagoStorage } from '../storage';
import { findWagoFlowNodes, type WagoFlowNode } from '../devices/flow-nodes';
import { WagoService } from '../controllers/service';
import { channelEnabled, MAX_CONFIGURATION_ITEMS } from '../../shared/configuration-limits';
import { MAX_CHANNELS } from './store';
import { commandActionError, type CommandChannel } from '../../channel-behavior';
import { WAGO_PERMISSION } from '../permissions';

export function configurationRejections(
  latest: WagoConfigurationRevision | null,
  runtime: ReturnType<WagoService['diagnostics']['read']>,
) {
  return latest?.rejectionErrors
    ? safeValidationSummaries(JSON.parse(latest.rejectionErrors))
    : latest && runtime.rejection?.revision === latest.revision && runtime.rejection.contentHash === latest.contentHash
      ? runtime.rejection.errors
      : [];
}

export function hasDraftChanges(
  draft: WagoConfigurationDraft | null,
  latest: WagoConfigurationRevision | null,
): boolean {
  return (
    !!draft &&
    (!latest ||
      configurationHash(JSON.parse(draft.snapshot)) !== latest.contentHash ||
      configurationHash({ metadata: draft.presetProvenance ? JSON.parse(draft.presetProvenance) : null }) !==
        configurationHash({ metadata: latest.presetProvenance ? JSON.parse(latest.presetProvenance) : null }))
  );
}

export function configurationSummary(
  draft: WagoConfigurationDraft | null,
  latest: WagoConfigurationRevision | null,
  applied: WagoConfigurationRevision | null,
  runtime: ReturnType<WagoService['diagnostics']['read']>,
  revisionMismatch: boolean,
): WagoDiagnostics['configuration'] {
  const validationErrors = draft ? validateSnapshot(JSON.parse(draft.snapshot)) : [];
  return {
    draftUpdatedAt: draft?.updatedAt ?? null,
    draftChanged: hasDraftChanges(draft, latest),
    validationErrorCount: validationErrors.length,
    // Codes originate in our validator. Omit messages and dynamic paths, which can include arbitrary draft values.
    validationCodes: [...new Set(validationErrors.map((error) => error.code))].slice(0, 50),
    validationErrors: safeValidationSummaries(validationErrors),
    rejectionErrors: configurationRejections(latest, runtime),
    publishedRevision: latest?.revision ?? null,
    publishedState: latest?.state ?? null,
    appliedRevision: applied?.revision ?? null,
    reportedRevision: runtime.revision ?? null,
    revisionMismatch,
    rejected: latest?.state === 'rejected',
  };
}

export function own<T>(values: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : undefined;
}

/** Commands conflict between flows, also between two flows of one resource. */
function referenceOwner(node: { resourceId: number | null; flowId?: number | null }): string {
  return node.flowId != null ? `flow ${node.flowId}` : `resource ${node.resourceId}`;
}

/** Every channel each device node uses, with what is wrong about it. A node about the controller itself has none. */
export function diagnosticReferences(
  nodes: ReadonlyArray<
    Pick<WagoFlowNode, 'id' | 'resourceId' | 'flowId' | 'flowName' | 'channelIds' | 'control' | 'action'>
  >,
  /** The applied configuration's channels, disabled ones included. */
  channels: Array<CommandChannel & { id: string }>,
): WagoDiagnostics['references'] {
  const channelsById = new Map(channels.map((channel) => [channel.id, channel]));
  return nodes.flatMap((node) =>
    node.channelIds.map((channelId) => {
      const { control, flowId, resourceId } = node;
      const conflicting = control
        ? nodes.filter(
            (other) =>
              other.control &&
              referenceOwner(other) !== referenceOwner(node) &&
              // Nodes without a channel share nothing.
              channelId !== '' &&
              other.channelIds.includes(channelId),
          )
        : [];
      return {
        nodeId: node.id,
        resourceId,
        flowId,
        flowName: node.flowName,
        channelId,
        control,
        href: nodePath(node),
        // A control node is invalid exactly when its execution would be refused (same rule as the command handler).
        invalid: control
          ? commandActionError(channelsById.get(channelId), node.action) !== null
          : !channelsById.has(channelId),
        conflict: conflicting.length > 0,
        ...conflictOwners(conflicting),
      };
    }),
  );
}

function nodePath({ id, resourceId, flowId }: Pick<WagoFlowNode, 'id' | 'resourceId' | 'flowId'>): string {
  const flow =
    resourceId === null
      ? `/devices/flows/${flowId}`
      : `/resources/${resourceId}/flows${flowId === null ? '' : `/${flowId}`}`;
  return `${flow}?node=${encodeURIComponent(id)}`;
}

/** Whose flows command the same channel. A global flow has no resource. */
function conflictOwners(conflicting: Array<Pick<WagoFlowNode, 'resourceId' | 'flowId'>>) {
  const resourceFlows = new Map<string, { resourceId: number; flowId: number | null }>();
  const globalFlowIds = new Set<number>();
  for (const { resourceId, flowId } of conflicting) {
    if (resourceId !== null) resourceFlows.set(`${resourceId}:${flowId}`, { resourceId, flowId });
    else if (flowId !== null) globalFlowIds.add(flowId);
  }
  const conflictResourceFlows = [...resourceFlows.values()];
  return {
    conflictResourceIds: [...new Set(conflictResourceFlows.map(({ resourceId }) => resourceId))],
    conflictResourceFlows,
    conflictFlowIds: [...globalFlowIds],
  };
}

export function runtimeStreamSummary(runtime: ReturnType<WagoService['diagnostics']['read']>) {
  return {
    sequenceGaps: runtime.activeStream ? runtime.sequenceGaps : null,
    dropCounts: runtime.dropCounts ?? null,
    activeStream: runtime.activeStream ?? null,
    trackingExhausted: runtime.trackingExhausted,
    stateConnected: runtime.connected ?? null,
    stateHardwareAvailable: runtime.hardwareAvailable ?? null,
    stateSourceAt: runtime.stateSourceAt ?? null,
    sequenceExplanation: runtime.activeStream
      ? 'Gaps are scoped to boot stream ID and message category; duplicates and retired streams are ignored.'
      : 'Legacy payloads have no source envelope; sequence gaps and source freshness are unavailable.',
  };
}

@Injectable()
export class WagoDiagnosticsService {
  public constructor(
    @Inject(Symbol.for('attraccess.plugin.context')) protected readonly context: PluginContext,
    @Inject(WagoService) protected readonly wago: WagoService,
  ) {}

  async get(controllerId: number): Promise<WagoDiagnostics> {
    const tables = openWagoStorage(this.context);
    const controller = await tables.controllers.get(controllerId);
    if (!controller) throw new NotFoundException('WAGO controller not found');
    const [draft, latest, applied, nodes] = await Promise.all([
      tables.configurationDrafts.findOne({ where: { controllerId } }),
      tables.configurationRevisions.findOne({
        where: { controllerId },
        orderBy: [{ field: 'revision', direction: 'desc' }],
      }),
      tables.configurationRevisions.findOne({
        where: { controllerId, state: 'applied' },
        orderBy: [{ field: 'revision', direction: 'desc' }],
      }),
      findWagoFlowNodes(this.context, { controllerId, limit: 1001 }),
    ]);
    const { runtime, runtimeGate, heartbeatAt, heartbeatFreshness, stateFreshness, connected, connectivity } =
      observeConnection(controller, this.wago);
    const runtimeUpdate = runtimeGate !== null;
    const snapshot = latest ? (JSON.parse(latest.snapshot) as WagoConfigurationSnapshot) : null;
    const appliedSnapshot = applied ? (JSON.parse(applied.snapshot) as WagoConfigurationSnapshot) : null;
    const expected = latest?.state === 'rejected' ? applied : latest;
    const revisionMismatch =
      !!expected &&
      (applied?.revision !== expected.revision ||
        runtime.revision !== expected.revision ||
        (runtime.activeStream !== undefined && runtime.contentHash !== expected.contentHash));
    // Disabled channels are never polled or published; filter them out before the channel cut so the
    // enabled ones, which the runtime bounds to the same 256, are always all listed.
    const configuredChannels = (appliedSnapshot ?? snapshot)?.logicalChannels ?? [];
    const enabledChannels = configuredChannels.filter(channelEnabled);
    const disabledChannels = configuredChannels
      .filter((channel) => !channelEnabled(channel))
      .slice(0, MAX_CONFIGURATION_ITEMS)
      .map((channel) => ({
        id: channel.id,
        profile: channel.profile,
        capabilities: channel.capabilities,
        availability: 'disabled' as const,
      }));
    const references = diagnosticReferences(nodes.slice(0, 1000), appliedSnapshot?.logicalChannels ?? []);
    return {
      controllerId,
      generatedAt: new Date().toISOString(),
      name: controller.name ?? controller.hardwareId,
      controllerModel: controller.controllerModel ?? null,
      connectivity,
      heartbeatAt,
      heartbeatFreshness,
      runtimeVersion: controller.runtimeVersion,
      protocolVersion: controller.protocolVersion,
      capabilities: (JSON.parse(controller.capabilities) as string[]).slice(0, 64),
      incompatible: !!controller.compatibilityError,
      ...runtimeStreamSummary(runtime),
      configuration: configurationSummary(draft, latest, applied, runtime, revisionMismatch),
      manualOutputChannelIds:
        !runtimeUpdate && connected && !revisionMismatch && stateFreshness === 'fresh'
          ? (runtime.manualOutputChannelIds ?? []).filter((id) =>
              appliedSnapshot?.logicalChannels.some(
                (channel) => channel.id === id && channel.capabilities.includes('output'),
              ),
            )
          : [],
      hardwareReadiness: 'unknown' as const,
      hardwareReadinessReason:
        'Reported hardware availability is shown when supplied; it does not prove physical I/O readiness. Applied configuration and cached output state are not physical proof.',
      channels: enabledChannels.slice(0, MAX_CHANNELS).map((channel) => {
        const values = [
          channel.capabilities.includes('input') ? own(runtime.inputs, channel.id) : undefined,
          channel.capabilities.includes('output') ? own(runtime.outputs, channel.id) : undefined,
          channel.capabilities.includes('measurement') ? own(runtime.measurements, channel.id) : undefined,
          channel.capabilities.includes('measurement') ? own(runtime.cumulativeMeasurements, channel.id) : undefined,
        ].filter((value) => value !== undefined);
        const samples = values.map((value) => {
          const sourceFreshness = freshness(value.sourceAt);
          const availabilityReason =
            controller.trustState !== 'claimed'
              ? 'untrusted'
              : runtimeUpdate
                ? 'runtime-update'
                : controller.compatibilityError
                  ? 'incompatible-runtime'
                  : runtime.trackingExhausted
                    ? 'stream-tracking-exhausted'
                    : runtime.connected !== true || !connected
                      ? 'disconnected-or-unknown'
                      : runtime.hardwareAvailable === false
                        ? 'hardware-unavailable'
                        : revisionMismatch || !applied
                          ? 'configuration-mismatch'
                          : own(runtime.faults, channel.id)
                            ? 'recent-fault'
                            : stateFreshness !== 'fresh'
                              ? 'state-source-unavailable-or-stale'
                              : value.streamId !== runtime.activeStream
                                ? 'old-or-legacy-stream'
                                : sourceFreshness !== 'fresh'
                                  ? `source-${sourceFreshness}`
                                  : 'current';
          return { ...value, sourceFreshness, current: availabilityReason === 'current', availabilityReason };
        });
        return {
          id: channel.id,
          profile: channel.profile,
          capabilities: channel.capabilities,
          disconnectPolicy: channel.disconnectPolicy,
          safeState: channel.capabilities.includes('output') ? 'not specified' : 'not applicable',
          samples,
          current: samples.length > 0 && samples.every((value) => value.current),
          fault: own(runtime.faults, channel.id) ?? null,
          acknowledgement: own(runtime.acknowledgements, channel.id) ?? null,
        };
      }),
      disabledChannels,
      faults: Object.entries(runtime.faults).map(([channelId, fault]) => ({ channelId, ...fault })),
      references,
      referencesTruncated: nodes.length > 1000,
      events: runtime.events,
      limitations: [
        'Hardware readiness remains unknown. Legacy samples have no source time and are never current.',
        'Diagnostics retain at most 256 enabled channels, 50 recent events and 15 minutes in this process. Disabled channels are listed without samples.',
        'Flow links select the affected node. Diagnostics warnings do not block resource usage; required flow nodes determine gating.',
        `The MQTT SDK exposes neither retained-message flags nor broker connection events. A controller counts as stale after ${FAST_STALE_AFTER_MS / 1000} seconds of silence (${STALE_AFTER_MS / 1000} seconds for runtimes without the fast heartbeat), or as soon as the broker publishes its last will.`,
        'Stream tracking keeps at most 16 retired boot stream IDs per controller and six category counters, and fails closed when exhausted. Replayed source times never become receipt times.',
      ],
    };
  }
}

@Auth(WAGO_PERMISSION)
@Controller('wago')
export class WagoDiagnosticsController {
  constructor(@Inject(WagoDiagnosticsService) private readonly diagnostics: WagoDiagnosticsService) {}
  @Get('controllers/:id/diagnostics')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.diagnostics.get(id);
  }
}
