import { Auth, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Inject, Injectable, NotFoundException, Param, ParseIntPipe } from '@nestjs/common';
import type { WagoDiagnostics } from '../../../diagnostics-types';
import { channelEnabled, CONFIGURATION_LIMIT_CODE } from '../../../shared/configuration-limits';
import type { WagoConfigurationSnapshot } from '../../configuration/model';
import type { WagoConfigurationRevision } from '../../configuration/revision.entity';
import { staleAfterMs } from '../../controllers/presence';
import { WagoService } from '../../controllers/service';
import { WAGO_PERMISSION } from '../../permissions';
import { openWagoStorage } from '../../storage';
import { findWagoFlowNodes } from '../flow-nodes';
import { freshness } from './envelope';

/** Never echo arbitrary device messages, unknown property names, or unknown error codes. */
const fields = new Set(
  'snapshot version physicalPoints logicalChannels id physicalPointId hardwareProfile channel profile capabilities disconnectPolicy mode timeoutMs range minimum maximum pulse durationMs guard channelId when feedback expected measurement unit scale offset'.split(
    ' ',
  ),
);
const codes = new Set(
  'invalid_snapshot unsupported_version invalid_channel invalid_collection invalid_object unknown_field required_field invalid_id duplicate_id unsupported_value invalid_capabilities unsupported_capability duplicate_capability unsupported_field invalid_range invalid_duration invalid_measurement invalid_feedback_channel invalid_timeout missing_capability unknown_reference invalid_reference content_hash_mismatch revision_mismatch hardware_unavailable configuration_commit_failed outputs_busy'.split(
    ' ',
  ),
).add(CONFIGURATION_LIMIT_CODE);

function safeValidationSummaries(value: unknown): Array<{ path: string; code: string }> {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).map((item) => {
    const error = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const path = typeof error.path === 'string' && error.path.length <= 256 ? error.path : '$';
    const tokens = path.replace(/\[(\d{1,5})\]/g, '.$1').split('.');
    const safe =
      (tokens[0] === '$' || tokens[0] === 'snapshot') &&
      tokens.slice(1).every((token) => fields.has(token) || /^\d{1,5}$/.test(token));
    return {
      path: safe ? path : '$',
      code: codes.has(error.code as string) ? (error.code as string) : 'validation_error',
    };
  });
}

function connectivityOf(trustState: string, lost: boolean, connected: boolean): WagoDiagnostics['connectivity'] {
  if (trustState !== 'claimed') return 'untrusted';
  if (lost) return 'disconnected';
  return connected ? 'online' : 'stale';
}

const channelsOf = (revision: WagoConfigurationRevision | null) =>
  revision ? (JSON.parse(revision.snapshot) as WagoConfigurationSnapshot).logicalChannels : undefined;

/** What the front panel and the controller page show of a controller now. */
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
    const newest = (where: { controllerId: number; state?: 'applied' }) =>
      tables.configurationRevisions.findOne({ where, orderBy: [{ field: 'revision', direction: 'desc' }] });
    const [latest, applied, nodes] = await Promise.all([
      newest({ controllerId }),
      newest({ controllerId, state: 'applied' }),
      findWagoFlowNodes(this.context, { controllerId, limit: 1000 }),
    ]);
    const values = this.wago.values.read(controllerId);
    // Only the state of the running boot counts here.
    const state = values.state?.streamId.toLowerCase() === values.activeStream ? values.state : undefined;
    const staleAfter = staleAfterMs(controller.capabilities);
    const fresh = (timestamp: string | null | undefined) => freshness(timestamp, Date.now(), staleAfter);
    const heartbeatAt = values.heartbeatAt ?? controller.lastHeartbeatAt;
    const lost =
      state?.connected === false || values.trackingExhausted || this.wago.values.connectionLost(controllerId);
    const connected = !lost && (fresh(heartbeatAt) === 'fresh' || fresh(state?.timestamp) === 'fresh');
    const expected = latest?.state === 'rejected' ? applied : latest;
    const revisionMismatch =
      !!expected &&
      (applied?.revision !== expected.revision ||
        state?.revision !== expected.revision ||
        state?.contentHash !== expected.contentHash);
    const live = connected && !revisionMismatch && fresh(state?.timestamp) === 'fresh' ? state : undefined;
    const countsNow =
      live?.connected === true &&
      live.hardwareAvailable !== false &&
      controller.trustState === 'claimed' &&
      !controller.compatibilityError &&
      !!applied;
    const appliedChannels = channelsOf(applied);
    const channels = appliedChannels ?? channelsOf(latest) ?? [];
    const faults = new Map(this.wago.values.faults(controllerId).map((fault) => [fault.channelId, fault]));
    return {
      controllerId,
      controllerModel: controller.controllerModel ?? null,
      connectivity: connectivityOf(controller.trustState, lost, connected),
      heartbeatFreshness: fresh(heartbeatAt),
      capabilities: JSON.parse(controller.capabilities) as string[],
      incompatible: !!controller.compatibilityError,
      dropCounts: values.dropCounts ?? null,
      configuration: {
        publishedRevision: latest?.revision ?? null,
        publishedState: latest?.state ?? null,
        appliedRevision: applied?.revision ?? null,
        revisionMismatch,
        rejected: latest?.state === 'rejected',
        rejectionErrors: latest?.rejectionErrors ? safeValidationSummaries(JSON.parse(latest.rejectionErrors)) : [],
      },
      manualOutputChannelIds: (live?.manualOutputChannelIds ?? []).filter((id) =>
        appliedChannels?.some((channel) => channel.id === id && channel.capabilities.includes('output')),
      ),
      // Disabled channels are never polled or published.
      channels: channels.filter(channelEnabled).map(({ id, capabilities }) => {
        const fault = faults.get(id);
        const samples = (
          [
            ['input', values.inputs],
            ['output', values.outputs],
            ['measurement', values.measurements],
          ] as const
        ).flatMap(([kind, collection]) => {
          const sample = capabilities.includes(kind) ? collection.get(id) : undefined;
          if (!sample || sample.invalidated) return [];
          const current =
            countsNow &&
            !fault &&
            sample.streamId.toLowerCase() === values.activeStream &&
            freshness(sample.timestamp) === 'fresh';
          const unit = 'unit' in sample ? (sample.unit as string) : undefined;
          return [{ kind, value: sample.value as boolean | number, ...(unit ? { unit } : {}), current }];
        });
        return {
          id,
          samples,
          current: samples.length > 0 && samples.every((sample) => sample.current),
          fault: fault ? { code: fault.code, receivedAt: fault.receivedAt } : null,
        };
      }),
      disabledChannels: channels
        .filter((channel) => !channelEnabled(channel))
        .map(({ id }) => ({ id, availability: 'disabled' as const })),
      references: nodes.flatMap((node) => node.channelIds.map((channelId) => ({ channelId }))),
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
