/** What the controller's Settings card shows: software, connection and MQTT logins left to delete. */
import { NotFoundException } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import type { ControllerManagement, LeftoverLogin } from '../../shared/management';
import { isReady, type WagoAccessService } from '../access/access';
import type { WagoController } from '../controllers/entity';
import { controllerMqttIdentity } from '../controllers/removal';
import { openWagoStorage } from '../storage';
import type { WagoChangeRecords } from './records';
import type { ConnectionChangeRecord } from './model';

export interface OverviewSources {
  context: PluginContext;
  access: WagoAccessService;
  records: WagoChangeRecords;
  /** The version this server installs. */
  desired: string | null;
  /** Whether the controller reports in now. Only then is a version or connection said to work again. */
  online: boolean;
}

export async function controllerOverview(
  controllerId: number,
  { context, access: accesses, records, desired, online }: OverviewSources,
): Promise<ControllerManagement> {
  const storage = openWagoStorage(context);
  const controller = await storage.controllers.get(controllerId);
  if (!controller) throw new NotFoundException('controller not found');
  const access = await accesses.latest(controllerId);
  const setup = access ? await storage.commissioningSessions.get(access.sessionId) : null;
  const update = await records.read(controllerId, 'update');
  const connection = await records.read(controllerId, 'connection');
  const running = controller.runtimeVersion || null;
  // A failure is history once the controller runs the version anyway.
  const failed = update?.state === 'failed' && update.value.to !== running ? update.value : null;
  const updating = update?.state === 'running' ? update.value : null;
  const confirmed = <T extends { restored: boolean }>(failure: T | undefined): T | null =>
    failure ? { ...failure, restored: failure.restored && online } : null;
  return {
    access: isReady(access) ? 'ready' : 'setup-required',
    address: access?.host ?? setup?.targetHost ?? null,
    mqttServerId: controller.mqttServerId ?? null,
    firmware: setup?.firmwareBaseline || null,
    model: controller.controllerModel ?? null,
    software: {
      running,
      desired,
      state: updating ? 'updating' : failed ? 'failed' : running && running === desired ? 'current' : 'unknown',
      from: updating?.from ?? failed?.from ?? null,
      to: updating?.to ?? failed?.to ?? null,
      failure: confirmed(failed?.failure),
    },
    connection: {
      state: connection?.state === 'running' ? 'changing' : connection ? 'failed' : 'idle',
      failure: connection?.state === 'failed' ? confirmed(connection.value.failure) : null,
      leftoverLogins: await leftoverLogins(context, controller, connection?.value),
    },
  };
}

async function leftoverLogins(
  context: PluginContext,
  { id, hardwareId, mqttServerId }: WagoController,
  change: ConnectionChangeRecord | undefined,
): Promise<LeftoverLogin[]> {
  const rows = await openWagoStorage(context).mqttCredentialRetirements.find({ where: { controllerId: id } });
  // The controller may be using the login on the server it was moving to.
  const maybeUsed = change && !change.failure?.restored ? change.mqttServerId : null;
  return Promise.all(
    rows
      .filter((row) => row.mqttServerId !== mqttServerId && row.mqttServerId !== maybeUsed)
      .map(async (row) => ({
        server: await serverName(context, row.mqttServerId),
        username: controllerMqttIdentity(hardwareId),
      })),
  );
}

export async function serverName(context: PluginContext, mqttServerId: number): Promise<string> {
  const server = await context.getMqttServerConfig(mqttServerId).catch(() => null);
  return server?.name ?? `#${mqttServerId}`;
}
