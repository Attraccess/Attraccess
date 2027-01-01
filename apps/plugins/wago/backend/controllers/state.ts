import { Inject } from '@nestjs/common';

import { PluginContext, PluginMqttSubscription, type PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';
import type { WagoStorage } from '../storage';

import { WagoController } from './entity';

import { WagoSettings } from './settings.entity';

import { WagoEnrollment } from './enrollment.entity';

import { WagoConfigurationDraft } from '../configuration/draft.entity';

import { WagoConfigurationRevision } from '../configuration/revision.entity';

import { WagoCommandHandler } from '../commands/handler';

import { WagoLiveStore } from '../devices/live/store';

import { PLUGIN_CONTEXT } from './model';

import { WagoControllerSummary } from './model';

import { type WagoManualCommandAuditResult } from '../audit/index';

import { type ConfigurationEditorMetadata } from '../configuration/editor';

import type { WagoExpectedDraft, WagoRevisionSummary } from '../configuration/drafts';

import type { WagoApplyOptions, WagoApplyResult } from '../configuration/revisions';

export abstract class WagoServiceState {
  constructor(@Inject(PLUGIN_CONTEXT) protected readonly context: PluginContext) {}

  /** What the controllers say; the live state and the device pages read it. */
  readonly values = new WagoLiveStore((message) => this.context.logger.warn(message));

  /** The record port of every WAGO table; opened when the application has bootstrapped. */
  protected storage!: WagoStorage;

  protected controllers!: WagoStorage['controllers'];

  protected readonly networkSubscriptions = new Map<number, PluginMqttSubscription[]>();

  protected networkSubscriptionRevision = 0;

  protected settings!: WagoStorage['settings'];

  protected enrollments!: WagoStorage['enrollments'];

  protected drafts!: WagoStorage['configurationDrafts'];

  protected revisions!: WagoStorage['configurationRevisions'];

  protected readonly subscriptions: PluginMqttSubscription[] = [];

  protected readonly enrollmentExpiryTimers = new Map<number, ReturnType<typeof setTimeout>>();

  protected readonly claimAcknowledgementSubscriptions = new Map<number, PluginMqttSubscription>();

  protected readonly claimLocks = new Map<number, Promise<void>>();

  protected readonly configurationLocks = new Map<number, Promise<void>>();

  protected readonly configurationReportQueues = new Map<
    number,
    { pending: Map<number, Buffer>; processing: boolean }
  >();

  protected readonly commands = new WagoCommandHandler({
    context: this.context,
    controllers: () => this.controllers,
    claimedController: (id) => this.claimedController(id),
    getSettings: () => this.getSettings(),
    appliedRevision: (id) => this.appliedRevision(id),
  });

  private readonly controllersListeners = new Set<() => void>();

  /** Called after a controller was claimed, moved or removed, or answered to a configuration. */
  onControllersChanged(listener: () => void): () => void {
    this.controllersListeners.add(listener);
    return () => void this.controllersListeners.delete(listener);
  }

  protected controllersChanged(): void {
    for (const listener of [...this.controllersListeners]) listener();
  }

  protected claimConfigurationLock = Promise.resolve();

  protected subscriptionRebuild = Promise.resolve();

  protected subscriptionRetryTimer: ReturnType<typeof setTimeout> | null = null;

  protected activeSubscriptionGeneration = 0;

  protected destroyed = false;

  protected abstract connectivity(controller: WagoController): WagoControllerSummary['connectivity'];

  protected abstract appliedRevision(controllerId: number): Promise<WagoConfigurationRevision | null>;

  protected abstract matchesVerifier(controller: WagoController, verifier: string): boolean;

  protected abstract validEnrollment(
    secret: string,
    serverId: number,
    hardwareId: string,
  ): Promise<WagoEnrollment | null>;

  protected abstract activeEnrollment(id: number | null): Promise<WagoEnrollment | null>;

  protected abstract activeEnrollments(): Promise<WagoEnrollment[]>;

  protected abstract isActiveEnrollment(enrollment: WagoEnrollment): boolean;

  protected abstract scheduleEnrollmentExpiry(enrollment: WagoEnrollment, delay?: number): void;

  protected abstract revokeEnrollment(enrollment: WagoEnrollment, assertOwned?: () => Promise<void>): Promise<void>;

  protected abstract clearClaimAcknowledgement(enrollmentId: number): void;

  protected abstract withClaimLock<T>(id: number, operation: () => Promise<T>): Promise<T>;

  protected abstract withClaimConfigurationLock<T>(operation: () => Promise<T>): Promise<T>;

  protected abstract claimedController(id: number): Promise<WagoController>;

  protected abstract withConfigurationLock<T>(id: number, operation: () => Promise<T>): Promise<T>;

  protected abstract scheduleSubscriptionRetry(): void;

  abstract refreshNetworkConnection(controllerId: number): Promise<void>;

  abstract onApplicationBootstrap(): Promise<void>;

  abstract onModuleDestroy(): void;

  abstract executeCommand(config: Record<string, unknown>, commandId?: string): Promise<void>;

  abstract manualCommand(
    controllerId: number,
    input: Record<string, unknown>,
    principal: PluginAuditPrincipal,
  ): Promise<WagoManualCommandAuditResult>;

  abstract list(): Promise<WagoControllerSummary[]>;

  abstract getSettings(): Promise<WagoSettings>;

  abstract setSettings(serverId?: number | null, operationalPrefix?: string): Promise<WagoSettings>;

  abstract setDefaultMqttServer(serverId: number | null): Promise<WagoSettings>;

  abstract createEnrollment(
    hardwareId: string,
    mqttServerId?: number,
    assertOwned?: () => Promise<void>,
  ): Promise<{
    id: number;
    broker: { host: string; port: number; useTls: boolean };
    username: string;
    password: string;
    claimSecret: string;
    expiresAt: string;
  }>;

  abstract revokeEnrollmentById(id: number, assertOwned?: () => Promise<void>): Promise<void>;

  abstract remove(id: number, assertOwned?: () => Promise<void>): Promise<number[]>;

  abstract retireLogin(controllerId: number, mqttServerId: number): Promise<void>;

  abstract claim(
    id: number,
    name: string,
    verifier: string,
    mqttServerId?: number,
    assertOwned?: () => Promise<void>,
  ): Promise<WagoController>;

  protected abstract prepareClaim(
    id: number,
    name: string,
    verifier: string,
    mqttServerId?: number,
    assertOwned?: () => Promise<void>,
    replaceUndelivered?: boolean,
  ): Promise<{
    controller: WagoController;
    enrollment: WagoEnrollment;
    mqttServerId: number;
    credential: { username: string; password: string };
    configuration: { protocolVersion: number; namespace: string; desiredTopic: string; reportedTopic: string };
    identity: string;
    previousController: Pick<WagoController, 'trustState' | 'name' | 'mqttServerId' | 'updatedAt'>;
    credentialDelivered: boolean;
  }>;

  protected abstract restoreUnclaimedController(
    {
      controller,
      mqttServerId,
      identity,
      previousController,
    }: {
      controller: WagoController;
      mqttServerId: number;
      identity: string;
      previousController: Pick<WagoController, 'trustState' | 'name' | 'mqttServerId' | 'updatedAt'>;
    },
    assertOwned?: () => Promise<void>,
  ): Promise<void>;

  protected abstract restoreUnclaimedControllerWhileLocked(
    {
      controller,
      mqttServerId,
      identity,
      previousController,
    }: {
      controller: WagoController;
      mqttServerId: number;
      identity: string;
      previousController: Pick<WagoController, 'trustState' | 'name' | 'mqttServerId' | 'updatedAt'>;
    },
    assertOwned?: () => Promise<void>,
  ): Promise<void>;

  protected abstract subscribeConfiguredServers(): Promise<void>;
  protected abstract refreshSubscriptionsAfter(change: string): Promise<void>;

  protected abstract rebuildSubscriptions(): Promise<void>;

  protected abstract unsubscribe(): void;

  protected abstract subscribeMqtt(
    ...args: Parameters<PluginContext['mqtt']['subscribe']>
  ): Promise<PluginMqttSubscription>;

  protected abstract isActiveSubscriptionGeneration(generation: number): boolean;

  protected abstract onDiscovery(serverId: number, topic: string, payload: Buffer): Promise<void>;

  protected abstract onHeartbeat(hardwareId: string, payload: Buffer): Promise<void>;

  protected abstract watchClaimAcknowledgement(
    prepared: {
      controller: WagoController;
      enrollment: WagoEnrollment;
      mqttServerId: number;
      credentialDelivered?: boolean;
    },
    acknowledgementToken: string,
  ): Promise<void>;

  protected abstract onConfigurationReported(controllerId: number, payload: Buffer): Promise<void>;

  protected abstract onCommandAcknowledgement(controllerId: number, payload: Buffer): void;

  protected abstract enqueueConfigurationReport(controllerId: number, payload: Buffer): void;

  protected abstract processConfigurationReports(
    controllerId: number,
    payload: Buffer,
    queue: { pending: Map<number, Buffer>; processing: boolean },
  ): Promise<void>;

  protected abstract configurationReportRevision(payload: Buffer): number | null;

  protected abstract publishRevision(
    controller: WagoController,
    revision: WagoConfigurationRevision,
  ): Promise<WagoConfigurationRevision>;

  abstract getDraft(controllerId: number): Promise<WagoConfigurationDraft | null>;

  abstract getConfigurationBaseline(controllerId: number): Promise<WagoConfigurationRevision | null>;

  abstract saveDraft(
    controllerId: number,
    snapshot: unknown,
    metadata?: ConfigurationEditorMetadata,
    principal?: PluginAuditPrincipal,
    expectedDraft?: WagoExpectedDraft,
  ): Promise<WagoConfigurationDraft>;

  abstract revisionsFor(
    controllerId: number,
    offset?: number,
    limit?: number,
  ): Promise<{ revisions: WagoRevisionSummary[]; offset: number; limit: number }>;

  abstract applyDraft(
    controllerId: number,
    options?: WagoApplyOptions,
    principal?: PluginAuditPrincipal,
  ): Promise<WagoApplyResult>;

  abstract restoreRevision(controllerId: number, revision: number): Promise<WagoConfigurationDraft>;

  protected abstract saveDraftWhileLocked(
    controllerId: number,
    snapshot: unknown,
    metadata?: ConfigurationEditorMetadata,
  ): Promise<WagoConfigurationDraft>;

  protected abstract requireConfigurationCompatibility(controller: WagoController): void;

  protected abstract latestRevision(controllerId: number): Promise<WagoConfigurationRevision | null>;
}
