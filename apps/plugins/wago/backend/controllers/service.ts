/** The claimed controllers and what can be done with them. The parts of the work are composed here. */
import { BadRequestException, Inject, Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { PluginContext, type PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { WagoAudit, type WagoManualCommandAuditResult } from '../audit/index';
import { WagoCommandError, WagoCommandHandler } from '../commands/handler';
import { WagoDraftStore } from '../configuration/drafts';
import { WagoPublications } from '../configuration/revisions';
import { freshness } from '../devices/live/envelope';
import { WagoClaims } from './claims';
import { KeyedLock, WagoCore } from './core';
import { WagoEnrollments } from './enrollment';
import type { WagoController } from './entity';
import { WagoInbound } from './inbound';
import { MqttSubscriptionError, PLUGIN_CONTEXT, type WagoControllerSummary } from './model';
import { staleAfterMs } from './presence';
import { WagoSettingsStore } from './settings';
import { WagoSubscriptions } from './subscriptions';

@Injectable()
export class WagoService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly core: WagoCore;
  private readonly settings: WagoSettingsStore;
  private readonly drafts: WagoDraftStore;
  private readonly publications: WagoPublications;
  private readonly enrollments: WagoEnrollments;
  private readonly claims: WagoClaims;
  private readonly inbound: WagoInbound;
  private readonly mqtt: WagoSubscriptions;
  private readonly commands: WagoCommandHandler;

  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {
    const core = new WagoCore(context);
    const claimConfiguration = new KeyedLock();
    this.core = core;
    this.settings = new WagoSettingsStore(core, claimConfiguration, () => this.mqtt.refreshAfter('a settings change'));
    this.drafts = new WagoDraftStore(core);
    this.publications = new WagoPublications(core, this.settings);
    this.enrollments = new WagoEnrollments(core, this.settings, () => this.mqtt);
    this.claims = new WagoClaims(
      core,
      this.settings,
      this.enrollments,
      this.publications,
      claimConfiguration,
      () => this.mqtt,
    );
    this.inbound = new WagoInbound(core, (...args) => this.enrollments.validEnrollment(...args));
    this.commands = new WagoCommandHandler({
      context,
      controllers: () => core.tables.controllers,
      claimedController: (id) => core.claimedController(id),
      getSettings: () => this.settings.get(),
      appliedRevision: (id) => core.appliedRevision(id),
    });
    this.mqtt = new WagoSubscriptions(core, this.settings, {
      activeEnrollments: () => this.enrollments.activeEnrollments(),
      discovery: (...args) => this.inbound.onDiscovery(...args),
      heartbeat: (...args) => this.inbound.onHeartbeat(...args),
      configurationReport: (...args) => this.publications.enqueueConfigurationReport(...args),
      commandAcknowledgement: (...args) => this.commands.acknowledge(...args),
    });
  }

  /** What the controllers say; the live state and the device pages read it. */
  get values() {
    return this.core.values;
  }

  onControllersChanged(listener: () => void): () => void {
    return this.core.onControllersChanged(listener);
  }

  readonly getSettings = () => this.settings.get();
  readonly setSettings: WagoSettingsStore['setSettings'] = (...args) => this.settings.setSettings(...args);
  readonly getDraft: WagoDraftStore['getDraft'] = (...args) => this.drafts.getDraft(...args);
  readonly getConfigurationBaseline: WagoDraftStore['getConfigurationBaseline'] = (...args) =>
    this.drafts.getConfigurationBaseline(...args);
  readonly saveDraft: WagoDraftStore['saveDraft'] = (...args) => this.drafts.saveDraft(...args);
  readonly revisionsFor: WagoDraftStore['revisionsFor'] = (...args) => this.drafts.revisionsFor(...args);
  readonly restoreRevision: WagoDraftStore['restoreRevision'] = (...args) => this.drafts.restoreRevision(...args);
  readonly applyDraft: WagoPublications['applyDraft'] = (...args) => this.publications.applyDraft(...args);
  readonly createEnrollment: WagoEnrollments['createEnrollment'] = (...args) =>
    this.enrollments.createEnrollment(...args);
  readonly revokeEnrollmentById: WagoEnrollments['revokeEnrollmentById'] = (...args) =>
    this.enrollments.revokeEnrollmentById(...args);
  readonly retainLatestConfiguration: WagoPublications['retainLatest'] = (...args) =>
    this.publications.retainLatest(...args);
  readonly claim: WagoClaims['claim'] = (...args) => this.claims.claim(...args);
  readonly remove: WagoClaims['remove'] = (...args) => this.claims.remove(...args);
  readonly releaseRegistration: WagoClaims['releaseRegistration'] = (...args) =>
    this.claims.releaseRegistration(...args);
  readonly retireLogin: WagoClaims['retireLogin'] = (...args) => this.claims.retireLogin(...args);
  readonly rememberLogin: WagoClaims['rememberLogin'] = (...args) => this.claims.rememberLogin(...args);
  readonly keepLogin: WagoClaims['keepLogin'] = (...args) => this.claims.keepLogin(...args);
  readonly refreshNetworkConnection = (controllerId: number) => this.mqtt.refreshController(controllerId);
  readonly refreshSubscriptionsAfter = (change: string) => this.mqtt.refreshAfter(change);

  async list(): Promise<WagoControllerSummary[]> {
    const controllers = await this.core.tables.controllers.find({ orderBy: [{ field: 'hardwareId' }] });
    return controllers.map((controller) => ({
      id: controller.id,
      hardwareId: controller.hardwareId,
      trustState: controller.trustState,
      name: controller.name,
      mqttServerId: controller.mqttServerId,
      enrollmentId: controller.enrollmentId,
      protocolVersion: controller.protocolVersion,
      runtimeVersion: controller.runtimeVersion,
      capabilities: controller.capabilities,
      lastSequence: Number(controller.lastSequence),
      lastHeartbeatAt: this.core.values.heartbeatAt(controller.id) ?? controller.lastHeartbeatAt,
      lastSeenAt: controller.lastSeenAt,
      compatibilityError: controller.compatibilityError,
      controllerModel: controller.controllerModel,
      createdAt: controller.createdAt,
      updatedAt: controller.updatedAt,
      connectivity: this.connectivity(controller),
    }));
  }

  private connectivity(controller: WagoController): WagoControllerSummary['connectivity'] {
    if (controller.trustState === 'untrusted') return 'untrusted';
    const heartbeatAt = this.core.values.heartbeatAt(controller.id) ?? controller.lastHeartbeatAt;
    if (
      this.core.values.connectionLost(controller.id) ||
      freshness(heartbeatAt, Date.now(), staleAfterMs(controller.capabilities)) !== 'fresh'
    )
      return 'stale';
    return 'online';
  }

  async manualCommand(
    controllerId: number,
    input: Record<string, unknown>,
    principal: PluginAuditPrincipal,
  ): Promise<WagoManualCommandAuditResult> {
    const keys = ['channelId', 'action', 'value', 'expectedConfigurationRevision', 'acknowledgementTimeoutSeconds'];
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some((key) => !keys.includes(key))
    )
      throw new BadRequestException('Invalid manual command');
    if (typeof input.channelId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(input.channelId))
      throw new BadRequestException('Invalid Logical Channel');
    const config = { ...input, controllerId };
    const errors = await this.commands.validate(config, true);
    if (errors.length) throw new BadRequestException('Manual command does not match the applied configuration');
    const commandId = randomUUID();
    const details = { commandId, channelId: input.channelId, operation: input.action as 'set' | 'pulse' | 'release' };
    const lifecycle = new WagoAudit(this.context).begin(principal, controllerId, 'manual_command', details);
    await lifecycle.attempt();
    let result: WagoManualCommandAuditResult['result'];
    try {
      await this.commands.execute(config, commandId, 'manual');
      result = 'acknowledged';
    } catch (error) {
      result =
        error instanceof WagoCommandError
          ? error.kind === 'controller-rejection' || error.kind === 'refused'
            ? 'rejected'
            : error.kind === 'acknowledgement-timeout'
              ? 'timeout'
              : 'transport_failure'
          : 'transport_failure';
    }
    await lifecycle.finish(result === 'acknowledged' ? 'succeeded' : 'failed', { result });
    return { ...details, result };
  }

  /** Resolves once the controller accepted the command, also when it had already done it under the same ID. */
  async executeCommand(config: Record<string, unknown>, commandId?: string): Promise<void> {
    return this.commands.execute(config, commandId);
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.enrollments.scheduleExpiries();
    try {
      await this.mqtt.refresh();
    } catch (error) {
      if (!(error instanceof MqttSubscriptionError)) throw error;
      this.context.logger.warn(
        `Could not establish WAGO MQTT subscriptions during startup: ${String(error.mqttError)}`,
      );
      this.mqtt.scheduleRetry();
    }
  }

  onModuleDestroy(): void {
    this.core.destroyed = true;
    this.mqtt.destroy();
    this.enrollments.destroy();
    this.commands.destroy();
  }
}
