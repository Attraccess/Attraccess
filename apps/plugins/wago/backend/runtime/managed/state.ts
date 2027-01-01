import { Inject } from '@nestjs/common';

import { PluginContext, type PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';
import type { WagoStorage } from '../../storage';

import { WagoManagedAccess } from './access.entity';

import { WagoDeviceOperations } from '../device-operations';

import { WagoRuntimeArtifactsService } from '../artifacts/service';

import {
  WagoRuntimeUpdateCoordinator,
  RuntimeUpdateFailure,
  type RuntimeUpdateRecord,
  type RuntimeUpdateStore,
  type ManagedRuntimeUpdateHost,
} from '../update/coordinator';

import type { WagoCommissioningSessionRow as WagoSetupRow } from '../../storage';

import { WagoController } from '../../controllers/entity';

import { WagoCommissioningReadiness } from '../readiness/readiness';

import { WagoService } from '../../controllers/service';

import { DiagnosticStream } from '../../diagnostics/envelope';

import { LiveHeartbeat, Credentials } from './contracts';

import { type RuntimeArtifactMetadata } from '../artifacts/catalog';

import { type BuildRuntimeArtifact } from '../artifacts/build';

export interface ManagedAccessStatus {
  physicalQualification: 'unverified';
  blocker?: RuntimeUpdateFailure;
  runtimeUpdateRequired?: boolean;
  runtime?: {
    runningVersion: WagoController['runtimeVersion'];
    runningImageId: string | null;
    desiredVersion: RuntimeArtifactMetadata['manifest']['runtimeVersion'] | null;
    desiredImageId: RuntimeArtifactMetadata['imageId'] | null;
  };
  sessionId: number | null;
  /** Where Attraccess reaches the controller, and the firmware its setup read. */
  address: string | null;
  firmware: string | null;
  management: string;
  keyFingerprint: string | null;
  update: RuntimeUpdateRecord | null;
}

export abstract class WagoManagedRuntimeServiceState {
  constructor(
    @Inject(Symbol.for('attraccess.plugin.context')) protected readonly context: PluginContext,
    @Inject(WagoService) protected readonly wago: WagoService,
    @Inject(WagoRuntimeArtifactsService) protected readonly artifacts: WagoRuntimeArtifactsService,
    @Inject(WagoCommissioningReadiness) protected readonly readiness: WagoCommissioningReadiness,
  ) {}

  protected storage!: WagoStorage;

  protected get access(): WagoStorage['managedAccess'] {
    return this.storage.managedAccess;
  }

  protected get updates(): WagoStorage['runtimeUpdates'] {
    return this.storage.runtimeUpdates;
  }

  protected get sessions(): WagoStorage['commissioningSessions'] {
    return this.storage.commissioningSessions;
  }

  protected get controllers(): WagoStorage['controllers'] {
    return this.storage.controllers;
  }

  /** The newest managed access bound to the controller. */
  protected latestAccess(controllerId: number): Promise<WagoManagedAccess | null> {
    return this.access.findOne({ where: { controllerId }, orderBy: [{ field: 'sessionId', direction: 'desc' }] });
  }

  protected operations!: WagoDeviceOperations;

  protected coordinator!: WagoRuntimeUpdateCoordinator;

  protected readonly heartbeats = new Map<number, LiveHeartbeat>();

  protected readonly heartbeatStreams = new Map<number, DiagnosticStream>();

  protected readonly runtimeActivations = new Map<
    string,
    { imageId: string; startedAt: number; previousStreamId?: string }
  >();

  protected readonly verifyingControllers = new Set<number>();

  protected readonly connectingControllers = new Set<number>();

  protected readonly reconciliationFailures = new Map<number, RuntimeUpdateFailure>();

  protected timer?: ReturnType<typeof setInterval>;

  protected destroyed = false;

  protected scanning = false;

  protected nextScanAt = 0;

  protected readonly connections = new Set<AbortController>();

  abstract onApplicationBootstrap(): void;

  abstract bind(sessionId: number, controllerId: number): Promise<void>;

  abstract enrol(
    session: WagoSetupRow,
    execute: (script: string) => Promise<string>,
    signal: AbortSignal,
  ): Promise<void>;

  abstract status(controllerId: number): Promise<ManagedAccessStatus>;

  protected abstract publicStatus(
    access: WagoManagedAccess | null,
    requestedControllerId?: number,
  ): Promise<ManagedAccessStatus>;

  abstract recoverPassword(sessionId: number, principal: PluginAuditPrincipal): Promise<{ password: string }>;

  abstract retire(controllerId: number): Promise<void>;

  abstract assertRemovable(controllerId: number): Promise<void>;

  abstract forgetAccess(controllerId: number): Promise<void>;

  abstract assertNetworkSettled(controllerId: number | null, fingerprint?: string): Promise<void>;

  abstract networkManagement(
    controllerId: number,
    targetHost: string,
    signal: AbortSignal,
  ): Promise<{
    sessionId: number;
    fingerprint: string;
    hardwareId: string;
    managementToken: string;
    encryptedCredentials: string;
    command: (header: string, payload?: Buffer) => Promise<string>;
    prepare: () => Promise<void>;
  }>;

  abstract networkChanged(controllerId: number): void;

  protected abstract setActiveState(
    sessionId: number,
    state: 'verified' | 'managed' | 'recovery_required',
  ): Promise<void>;

  abstract retryRuntime(controllerId: number): Promise<void>;

  protected abstract desired(): Promise<BuildRuntimeArtifact>;

  protected abstract loadSession(sessionId: number): Promise<WagoManagedAccess | null>;

  protected abstract required(controllerId: number): Promise<WagoManagedAccess>;

  protected abstract credentials(access: WagoManagedAccess): Credentials;

  protected abstract connection(
    access: WagoManagedAccess,
    header: string,
    signal?: AbortSignal,
    file?: string | Buffer,
    targetHost?: string,
  ): Promise<string>;

  protected abstract prove(access: WagoManagedAccess, signal?: AbortSignal): Promise<void>;

  protected abstract wake(): void;

  protected abstract refreshRuntimePolicy(id: number): Promise<LiveHeartbeat | undefined>;

  protected abstract reconcileConnection(id: number): Promise<void>;

  protected abstract scan(): Promise<void>;

  protected abstract securityAudit(
    id: number,
    action: 'root_recovery' | 'security_apply' | 'security_recover',
    principal: PluginAuditPrincipal,
    operationId: string,
    outcome: 'attempted' | 'succeeded' | 'failed',
  ): Promise<void>;

  protected abstract updateStore(): RuntimeUpdateStore;

  protected abstract updateHost(): ManagedRuntimeUpdateHost;

  protected abstract auditUpdate(record: RuntimeUpdateRecord): Promise<void>;

  abstract onModuleDestroy(): Promise<void>;
}
