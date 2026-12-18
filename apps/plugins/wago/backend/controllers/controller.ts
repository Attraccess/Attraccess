import { Auth, type AuthenticatedRequest, type PluginContext, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { type WagoConfigurationSnapshot, type WagoPresetApplication } from '../configuration/model';
import { type ConfigurationEditorMetadata } from '../configuration/editor';
import { WagoAudit, wagoAuditPrincipal, type WagoAuditDetails } from '../audit/index';
import { type WagoRemovalOptions } from './model';
import { commissioningPrincipal } from '../commissioning/audit';
import { WagoCommissioningService } from '../commissioning/service';
import { WagoCredentialRotationService } from '../credentials/service';
import { WagoNetworkChangeService } from '../network/service';
import { WagoService } from './service';
import { WAGO_PERMISSION } from '../permissions';

export type CommissioningAttemptInput = {
  confirmInstall?: boolean;
  temporarySsh?: { username?: string; password?: string };
};

export function validateCommissioningAttempt(body: CommissioningAttemptInput, intent: 'installation' | 'recovery') {
  if (body?.confirmInstall !== true) throw new BadRequestException(`Explicit ${intent} consent is required`);
  if (
    typeof body.temporarySsh?.username !== 'string' ||
    !body.temporarySsh.username.trim() ||
    typeof body.temporarySsh.password !== 'string' ||
    !body.temporarySsh.password
  ) {
    throw new BadRequestException('Temporary SSH username and password are required');
  }
  return {
    confirmInstall: true as const,
    temporarySsh: { username: body.temporarySsh.username, password: body.temporarySsh.password },
  };
}

@Auth(WAGO_PERMISSION)
@Controller('wago')
export class WagoControllerApi {
  public constructor(
    @Inject(WagoService) protected readonly wago: WagoService,
    @Inject(WagoCommissioningService) protected readonly commissioning: WagoCommissioningService,
    @Inject(WagoCredentialRotationService) protected readonly credentialRotation: WagoCredentialRotationService,
    @Inject(Symbol.for('attraccess.plugin.context')) context?: PluginContext,
    @Inject(WagoNetworkChangeService) protected readonly network?: WagoNetworkChangeService,
  ) {
    this.audit = new WagoAudit(context as PluginContext);
  }

  protected readonly audit: WagoAudit;

  @Get('controllers/:id/configuration/revisions/:revision/preview') previewRevision(
    @Param('id', ParseIntPipe) id: number,
    @Param('revision', ParseIntPipe) revision: number,
  ) {
    return this.wago.previewRevision(id, revision);
  }

  @Post('controllers/:id/configuration/revisions/:revision/acknowledge-rejection') acknowledgeRejection(
    @Param('id', ParseIntPipe) id: number,
    @Param('revision', ParseIntPipe) revision: number,
    @Req() request: AuthenticatedRequest,
    @Body() body?: { contentHash?: string; reportedAt?: string },
  ) {
    return this.wago.acknowledgeRejection(id, revision, body ?? {}, wagoAuditPrincipal(request));
  }

  @Post('controllers/:id/configuration/rollback/:revision') rollback(
    @Param('id', ParseIntPipe) id: number,
    @Param('revision', ParseIntPipe) revision: number,
    @Req() request: AuthenticatedRequest,
    @Body() body?: { force?: boolean; sourceHash?: string; currentHash?: string | null; draftHash?: string },
  ) {
    return this.wago.rollback(
      id,
      revision,
      body?.force === true,
      body?.sourceHash,
      body?.currentHash,
      body?.draftHash,
      wagoAuditPrincipal(request),
    );
  }

  @Post('controllers/:id/configuration/publish') publishDraft(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: AuthenticatedRequest,
    @Body() body?: { force?: boolean; reviewedHash?: string },
  ) {
    return this.wago.publishDraft(id, body?.force === true, body?.reviewedHash, wagoAuditPrincipal(request));
  }

  @Get('controllers/:id/configuration/revisions') revisions(
    @Param('id', ParseIntPipe) id: number,
    @Query('offset') offset?: string,
    @Query('limit') limit?: string,
  ) {
    return this.wago.revisionsFor(id, Number(offset), Number(limit));
  }

  @Post('controllers/:id/configuration/review') reviewDraft(@Param('id', ParseIntPipe) id: number) {
    return this.wago.reviewDraft(id);
  }

  @Post('controllers/:id/configuration/validate') validateDraft(
    @Param('id', ParseIntPipe) id: number,
    @Body() body?: { snapshot?: unknown },
  ) {
    return this.wago.validateDraft(id, body?.snapshot);
  }

  @Post('controllers/:id/configuration/draft') saveDraft(
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      snapshot?: unknown;
      metadata?: ConfigurationEditorMetadata;
      expectedDraft?: { snapshot: string; presetProvenance: string | null; updatedAt: string } | null;
    },
    @Req() request: AuthenticatedRequest,
  ) {
    return this.wago.saveDraft(id, body?.snapshot, body?.metadata, wagoAuditPrincipal(request), body?.expectedDraft);
  }

  @Post('controllers/:id/configuration/presets/apply') applyPreset(
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      application?: WagoPresetApplication;
      selectedPaths?: string[];
      previewedDraftHash?: string;
      snapshot?: WagoConfigurationSnapshot;
    },
    @Req() request?: AuthenticatedRequest,
  ) {
    if (!body?.application) throw new BadRequestException('application is required');
    return this.wago.applyPreset(
      id,
      body.application,
      body.selectedPaths ?? [],
      body.previewedDraftHash ?? '',
      body.snapshot,
      wagoAuditPrincipal(request as AuthenticatedRequest),
    );
  }

  @Post('controllers/:id/configuration/presets/preview') previewPreset(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { application?: WagoPresetApplication; snapshot?: WagoConfigurationSnapshot },
  ) {
    if (!body?.application) throw new BadRequestException('application is required');
    return this.wago.previewPreset(id, body.application, body.snapshot);
  }

  @Get('configuration/presets') presets() {
    return this.wago.presets();
  }

  @Get('controllers/:id/configuration/baseline') baseline(@Param('id', ParseIntPipe) id: number) {
    return this.wago.getConfigurationBaseline(id);
  }

  @Get('controllers/:id/configuration/draft') draft(@Param('id', ParseIntPipe) id: number) {
    return this.wago.getDraft(id);
  }

  // Removal resets the CC100's root password and deletes its management access, like commissioning in reverse.
  @NotAnMcpTool('Host lifecycle: decommissions the PLC and resets its root password')
  @Delete('controllers/:id')
  async removeController(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: AuthenticatedRequest,
    @Query('force') force?: string,
  ) {
    if (force !== undefined && force !== 'true' && force !== 'false')
      throw new BadRequestException('force must be true or false');
    const forced = force === 'true';
    await this.removeWithAudit(id, request, forced ? 'forced_unclaim' : 'unclaim', {}, forced, {});
  }

  /** What removing the controller needs done by hand on the broker, so the dialog can ask before it sends anything. */
  @NotAnMcpTool('Host lifecycle: reports the broker credentials removal needs revoked by hand')
  @Get('controllers/:id/removal')
  removalInfo(@Param('id', ParseIntPipe) id: number) {
    return this.wago.removalInfo(id);
  }

  // The operator revoked the controller's MQTT credentials on the broker by hand; the audit names them.
  @NotAnMcpTool('Host lifecycle: removes a controller after the operator revoked its MQTT credentials by hand')
  @Post('controllers/:id/removal/manual-revocation')
  async confirmManualRevocation(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { credentialsRevoked?: unknown; force?: unknown },
    @Req() request: AuthenticatedRequest,
  ) {
    if (
      !body ||
      typeof body !== 'object' ||
      Object.keys(body).some((key) => key !== 'credentialsRevoked' && key !== 'force') ||
      body.credentialsRevoked !== true
    )
      throw new BadRequestException('Confirm that the MQTT credentials were revoked');
    if (body.force !== undefined && typeof body.force !== 'boolean')
      throw new BadRequestException('force must be true or false');
    const forced = body.force === true;
    await this.removeWithAudit(
      id,
      request,
      'manual_revocation_confirmed',
      { removal: forced ? 'force' : 'cleanup' },
      forced,
      {
        manualRevocationConfirmed: true,
      },
    );
  }

  private async removeWithAudit(
    id: number,
    request: AuthenticatedRequest,
    action: 'unclaim' | 'forced_unclaim' | 'manual_revocation_confirmed',
    details: WagoAuditDetails,
    forced: boolean,
    options: WagoRemovalOptions,
  ): Promise<void> {
    // The audit covers the device cleanup, so a removal that stops there is recorded as failed. Once the registration
    // is gone the removal happened: a later error in tidying up its records is reported, but does not undo that.
    let removed = false;
    let cleanupFailure: { error: unknown } | undefined;
    await this.audit.run(wagoAuditPrincipal(request), id, action, details, async () => {
      try {
        await this.commissioning.removeControllerSafely(
          id,
          async (assertOwned) => {
            const hardwareId = await this.wago.remove(id, assertOwned, options);
            removed = true;
            return hardwareId;
          },
          forced,
          options,
        );
      } catch (error) {
        if (!removed) throw error;
        cleanupFailure = { error };
      }
    });
    if (cleanupFailure) throw cleanupFailure.error;
  }

  @Post('controllers/:id/commands')
  manualCommand(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: Record<string, unknown>,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.wago.manualCommand(id, body, wagoAuditPrincipal(request));
  }

  @Post('controllers/:id/credentials/rotate')
  @NotAnMcpTool('Credential flow: PLC credentials and commissioning')
  async rotateCredentials(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { confirm?: boolean; retry?: boolean },
    @Req() request: AuthenticatedRequest,
  ) {
    if (!body || Object.keys(body).some((key) => key !== 'confirm' && key !== 'retry') || body.confirm !== true)
      throw new BadRequestException('Explicit credential rotation consent is required');
    if (body.retry !== undefined && typeof body.retry !== 'boolean')
      throw new BadRequestException('Invalid rotation retry flag');
    const delivery = body.retry === true ? null : await this.credentialRotation.epochDelivery(id);
    if (delivery) {
      // The network change takes the controller's operation lease itself.
      const principal = wagoAuditPrincipal(request);
      return this.audit.run(principal, id, 'credential_rotation', {}, async () => {
        await this.network.apply(id, delivery, principal);
        return this.credentialRotation.status(id);
      });
    }
    const settings = await this.wago.getSettings();
    return this.commissioning.operateControllerSafely(
      id,
      (_assertOwned, guard) =>
        this.credentialRotation.rotate(
          id,
          settings.operationalPrefix,
          wagoAuditPrincipal(request),
          guard,
          body.retry === true,
        ),
      true,
    );
  }

  @Get('controllers/:id/credentials/rotation')
  credentialRotationStatus(@Param('id', ParseIntPipe) id: number) {
    return this.credentialRotation.status(id);
  }

  @Post('controllers/:id/credentials/manual/complete')
  @NotAnMcpTool('Credential flow: PLC credentials and commissioning')
  completeManualCredentials(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { name?: string; verifier?: string; username?: string; password?: string },
    @Req() request: AuthenticatedRequest,
  ) {
    const principal = wagoAuditPrincipal(request);
    if (
      !body ||
      Object.keys(body).some((key) => !['name', 'verifier', 'username', 'password'].includes(key)) ||
      typeof body.name !== 'string' ||
      !body.name ||
      typeof body.verifier !== 'string' ||
      !body.verifier ||
      typeof body.username !== 'string' ||
      !body.username ||
      typeof body.password !== 'string' ||
      !body.password
    )
      throw new BadRequestException('Controller name, physical verifier and provisioned credentials are required');
    const input = { name: body.name, verifier: body.verifier, username: body.username, password: body.password };
    return this.commissioning.operateControllerSafely(id, (assertOwned) =>
      this.wago.completeManualCredentials(id, input, principal, assertOwned),
    );
  }

  @Post('controllers/:id/claim')
  @NotAnMcpTool('Credential flow: delivers broker credentials to the PLC')
  claim(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { name?: string; verifier?: string; mqttServerId?: number },
    @Req() request: AuthenticatedRequest,
  ) {
    return this.audit.run(wagoAuditPrincipal(request), id, 'claim', {}, () =>
      this.wago.claim(id, body?.name ?? '', body?.verifier ?? '', body?.mqttServerId),
    );
  }

  @Post('commissioning/sessions/:id/enrollment/restart')
  @NotAnMcpTool('Credential flow: PLC credentials and commissioning')
  restartEnrollment(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: CommissioningAttemptInput,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.commissioning.restartEnrollment(
      id,
      validateCommissioningAttempt(body, 'installation'),
      commissioningPrincipal(request),
    );
  }

  @Delete('commissioning/sessions/:id')
  async removeCommissioningSession(@Param('id', ParseIntPipe) id: number) {
    await this.commissioning.remove(id);
  }

  @Post('commissioning/sessions/:id/revoke')
  revokeCommissioningSession(@Param('id', ParseIntPipe) id: number) {
    return this.commissioning.revoke(id);
  }

  @Post('commissioning/sessions/:id/management/:action')
  @NotAnMcpTool('Credential flow: PLC credentials and commissioning')
  manageSecurity(
    @Param('id', ParseIntPipe) id: number,
    @Param('action') action: string,
    @Body() body: Parameters<WagoCommissioningService['manageSecurity']>[2],
    @Req() request: AuthenticatedRequest,
  ) {
    if (!['inspect', 'review', 'apply', 'recover'].includes(action))
      throw new BadRequestException('Unknown management action');
    return this.commissioning.manageSecurity(
      id,
      action as Parameters<WagoCommissioningService['manageSecurity']>[1],
      body ?? {},
      commissioningPrincipal(request),
    );
  }

  @Post('commissioning/sessions/:id/platform/:action')
  @NotAnMcpTool('Credential flow: PLC credentials and commissioning')
  platformAction(
    @Param('id', ParseIntPipe) id: number,
    @Param('action') action: string,
    @Body() body: Parameters<WagoCommissioningService['platform']>[2],
    @Req() request: AuthenticatedRequest,
  ) {
    if (!['inspect', 'activate', 'recover'].includes(action)) throw new BadRequestException('Unknown platform action');
    return this.commissioning.platform(
      id,
      action as Parameters<WagoCommissioningService['platform']>[1],
      body ?? {},
      commissioningPrincipal(request),
    );
  }

  @Get('commissioning/sessions/:id/management')
  managementStatus(@Param('id', ParseIntPipe) id: number) {
    return this.commissioning.managementStatus(id);
  }

  @Get('commissioning/sessions/:id/verification')
  commissioningVerification(@Param('id', ParseIntPipe) id: number) {
    return this.commissioning.verification(id);
  }

  @Post('commissioning/sessions/:id/recover')
  @NotAnMcpTool('Credential flow: PLC credentials and commissioning')
  recoverCommissioningSession(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: CommissioningAttemptInput,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.commissioning.recover(
      id,
      validateCommissioningAttempt(body, 'recovery'),
      commissioningPrincipal(request),
    );
  }

  @Post('commissioning/sessions/:id/deliver')
  @NotAnMcpTool('Credential flow: PLC credentials and commissioning')
  deliverCommissioningSession(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: CommissioningAttemptInput,
    @Req() request?: AuthenticatedRequest,
  ) {
    return this.commissioning.deliver(
      id,
      validateCommissioningAttempt(body, 'installation'),
      commissioningPrincipal(request),
    );
  }

  @Post('commissioning/sessions/:id/confirm-host-key')
  @NotAnMcpTool('Credential flow: PLC credentials and commissioning')
  confirmCommissioningHostKey(
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      hostKeyFingerprint?: string;
      trustMethod?: 'trusted_inventory' | 'isolated_service_connection';
      physicalIdentityConfirmed?: boolean;
    },
  ) {
    if (!body?.hostKeyFingerprint) throw new BadRequestException('SSH host-key fingerprint is required');
    return this.commissioning.confirmHostKey(
      id,
      body.hostKeyFingerprint,
      body.trustMethod,
      body.physicalIdentityConfirmed,
    );
  }

  @Post('commissioning/sessions')
  @NotAnMcpTool('Credential flow: PLC credentials and commissioning')
  createCommissioningSession(
    @Body() body: { mqttServerId?: number; targetHost?: string; name?: string },
    @Req() request?: AuthenticatedRequest,
  ) {
    if (!body?.mqttServerId) throw new BadRequestException('MQTT server is required');
    if (!body.name?.trim()) throw new BadRequestException('controller name is required');
    return this.commissioning.create(
      {
        mqttServerId: body.mqttServerId,
        targetHost: body.targetHost ?? '',
        name: body.name,
      },
      commissioningPrincipal(request),
    );
  }

  @Get('commissioning/sessions')
  commissioningSessions(@Query('limit') limit?: string, @Query('offset') offset?: string) {
    return this.commissioning.list(Number(limit), Number(offset));
  }

  @Get('commissioning/support')
  commissioningSupport() {
    return this.commissioning.support();
  }

  @Post('settings')
  setSettings(@Body() body: { defaultMqttServerId?: number | null; operationalPrefix?: string }) {
    return this.wago.setSettings(body?.defaultMqttServerId, body?.operationalPrefix);
  }

  @Get('settings')
  settings() {
    return this.wago.getSettings();
  }

  @Get('controllers') list() {
    return this.wago.list();
  }
}
