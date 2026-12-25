import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { commandActionError } from '../../channel-behavior';
import { type WagoConfigurationSnapshot } from '../configuration/model';
import { mayHaveBeenSent } from '../protocol/delivery';
import { commandTopic, parseControllerJson } from '../protocol/index';
import { WagoConfigurationRevision } from '../configuration/revision.entity';
import type { WagoControllerRow, WagoStorage } from '../storage';

export const DEFAULT_COMMAND_TIMEOUT_SECONDS = 30;

export const MAX_COMMAND_TIMEOUT_SECONDS = 300;

export function isAcknowledgementFailure(error: unknown): error is { acknowledgementError: Error } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'acknowledgementError' in error &&
    (error as { acknowledgementError: unknown }).acknowledgementError instanceof Error
  );
}

export function positiveInteger(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && (value as number) > 0 ? (value as number) : undefined;
}

export type Dependencies = {
  context: PluginContext;
  controllers: () => WagoStorage['controllers'];
  claimedController: (id: number) => Promise<WagoControllerRow>;
  getSettings: () => Promise<{ operationalPrefix: string }>;
  appliedRevision: (controllerId: number) => Promise<WagoConfigurationRevision | null>;
  onCommand?: (controllerId: number, channelId: string, id: string) => void;
  onCommandFailure?: (id: string, status: 'dispatch-failed' | 'timeout') => void;
};

export type WagoCommandConfig = {
  controllerId?: unknown;
  channelId?: unknown;
  action?: unknown;
  value?: unknown;
  expectedConfigurationRevision?: unknown;
  acknowledgementTimeoutSeconds?: unknown;
};

type CommandFieldError = { field: string; message: string; value?: unknown };

export class WagoCommandError extends Error {
  constructor(
    message: string,
    readonly kind:
      /** Not sent: it does not fit the controller or its applied configuration. */
      | 'refused'
      | 'transport-dispatch'
      | 'acknowledgement-timeout'
      | 'controller-rejection'
      /** Attraccess stopped while it waited for the answer. */
      | 'cancelled',
  ) {
    super(message);
    this.name = 'WagoCommandError';
  }
}

export class WagoCommandHandler {
  public constructor(protected readonly dependencies: Dependencies) {}

  protected readonly pending = new Map<
    string,
    { controllerId: number; resolve: () => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();

  protected reject(id: string, error: Error): void {
    if (error instanceof WagoCommandError && error.kind === 'acknowledgement-timeout')
      this.dependencies.onCommandFailure?.(id, 'timeout');
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    pending.reject(error);
  }

  protected resolve(id: string): void {
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    pending.resolve();
  }

  protected waitForAcknowledgement(id: string, controllerId: number, timeoutSeconds: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () =>
          this.reject(
            id,
            new WagoCommandError('Timed out waiting for WAGO controller acknowledgement', 'acknowledgement-timeout'),
          ),
        timeoutSeconds * 1000,
      );
      this.pending.set(id, { controllerId, resolve, reject, timer });
    });
  }

  private timeoutErrors({ acknowledgementTimeoutSeconds: value }: WagoCommandConfig): CommandFieldError[] {
    if (value === undefined) return [];
    const seconds = positiveInteger(value);
    const message =
      seconds === undefined
        ? 'Acknowledgement timeout must be a positive number of seconds.'
        : seconds > MAX_COMMAND_TIMEOUT_SECONDS
          ? `Acknowledgement timeout must not exceed ${MAX_COMMAND_TIMEOUT_SECONDS} seconds.`
          : null;
    return message ? [{ field: 'acknowledgementTimeoutSeconds', message, value }] : [];
  }

  protected parse(
    config: WagoCommandConfig,
    manual = false,
  ):
    | {
        value: {
          controllerId: number;
          channelId: string;
          action: 'set' | 'pulse' | 'release';
          value?: boolean;
          /** Manual commands only: the applied revision the operator's controls were built from. */
          expectedConfigurationRevision?: number;
          acknowledgementTimeoutSeconds: number;
        };
      }
    | { errors: CommandFieldError[] } {
    const errors: CommandFieldError[] = [];
    const controllerId = positiveInteger(config.controllerId);
    const expectedConfigurationRevision = manual ? positiveInteger(config.expectedConfigurationRevision) : undefined;
    const channelId = typeof config.channelId === 'string' && config.channelId.trim() ? config.channelId : undefined;
    const action =
      config.action === 'set' || config.action === 'pulse' || (manual && config.action === 'release')
        ? config.action
        : undefined;
    const acknowledgementTimeoutSeconds =
      positiveInteger(config.acknowledgementTimeoutSeconds) ?? DEFAULT_COMMAND_TIMEOUT_SECONDS;
    if (!controllerId)
      errors.push({ field: 'controllerId', message: 'A WAGO controller is required.', value: config.controllerId });
    if (!channelId)
      errors.push({ field: 'channelId', message: 'A Logical Channel is required.', value: config.channelId });
    if (!action) errors.push({ field: 'action', message: 'A supported operation is required.', value: config.action });
    if (action === 'set' && typeof config.value !== 'boolean')
      errors.push({ field: 'value', message: 'Set state requires a boolean value.', value: config.value });
    if (manual && !expectedConfigurationRevision)
      errors.push({
        field: 'expectedConfigurationRevision',
        message: 'A configuration revision is required.',
        value: config.expectedConfigurationRevision,
      });
    errors.push(...this.timeoutErrors(config));
    if (errors.length) return { errors };
    return {
      value: {
        controllerId: controllerId as number,
        channelId: channelId as string,
        action: action as 'set' | 'pulse',
        ...(action === 'set' ? { value: config.value as boolean } : {}),
        ...(manual ? { expectedConfigurationRevision } : {}),
        acknowledgementTimeoutSeconds,
      },
    };
  }

  destroy(): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new WagoCommandError('WAGO command cancelled during shutdown', 'cancelled'));
      this.pending.delete(id);
    }
  }

  acknowledge(controllerId: number, payload: Buffer): void {
    let acknowledgement: { id?: unknown; status?: unknown; error?: unknown; message?: unknown };
    try {
      acknowledgement = parseControllerJson(payload, 'command acknowledgement') as typeof acknowledgement;
    } catch {
      return;
    }
    if (
      !acknowledgement ||
      typeof acknowledgement !== 'object' ||
      typeof acknowledgement.id !== 'string' ||
      !['accepted', 'duplicate', 'rejected'].includes(acknowledgement.status as string)
    )
      return;
    const pending = this.pending.get(acknowledgement.id);
    if (!pending || pending.controllerId !== controllerId) return;
    if (acknowledgement.status === 'accepted' || acknowledgement.status === 'duplicate')
      return this.resolve(acknowledgement.id);
    this.reject(
      acknowledgement.id,
      new WagoCommandError(
        typeof acknowledgement.message === 'string'
          ? acknowledgement.message
          : typeof acknowledgement.error === 'string'
            ? acknowledgement.error
            : 'controller rejected command',
        'controller-rejection',
      ),
    );
  }

  async execute(config: Record<string, unknown>, commandId: string = randomUUID(), source?: 'manual'): Promise<void> {
    const { errors, revision } = await this.check(config, source === 'manual');
    const parsed = this.parse(config, source === 'manual');
    const problems = 'errors' in parsed ? parsed.errors : errors;
    if ('errors' in parsed || problems.length)
      throw new WagoCommandError(problems.map((error) => error.message).join(' '), 'refused');
    const { controllerId, channelId, action, value, acknowledgementTimeoutSeconds } = parsed.value;
    const controller = await this.dependencies.claimedController(controllerId);
    if (!controller.mqttServerId)
      throw new WagoCommandError(`WAGO controller ${controllerId} has no MQTT server`, 'transport-dispatch');
    const settings = await this.dependencies.getSettings();
    const id = commandId;
    this.dependencies.onCommand?.(controllerId, channelId, id);
    const command = JSON.stringify({
      id,
      expiresAt: new Date(Date.now() + acknowledgementTimeoutSeconds * 1000).toISOString(),
      channelId,
      action,
      ...(action === 'set' ? { value } : {}),
      ...(source ? { source } : {}),
      // The revision this command was just checked against. The runtime refuses it if another one took over meanwhile.
      expectedConfigurationRevision: revision,
    });
    const acknowledgement = this.waitForAcknowledgement(id, controllerId, acknowledgementTimeoutSeconds);
    // Observe rejection immediately: publication can stall after the controller rejects or times out.
    const acknowledgementFailure = new Promise<never>((_resolve, reject) =>
      acknowledgement.then(
        () => undefined,
        (error) => reject({ acknowledgementError: error }),
      ),
    );
    let dispatchTimer: ReturnType<typeof setTimeout> | undefined;
    const dispatchDeadline = new Promise<never>((_resolve, reject) => {
      dispatchTimer = setTimeout(
        () => reject(new WagoCommandError('WAGO command dispatch timed out', 'acknowledgement-timeout')),
        acknowledgementTimeoutSeconds * 1000,
      );
    });
    try {
      const publication = this.dependencies.context.mqtt.publish(
        controller.mqttServerId,
        commandTopic(settings.operationalPrefix, controller.hardwareId),
        command,
        { qos: 1, retain: false },
      );
      // A broker that did not answer in time may still have the command: the controller's answer decides then, and
      // the command expires on the controller when it comes too late.
      const sent = Promise.resolve(publication).catch((error: unknown) => {
        if (!mayHaveBeenSent(error)) throw error;
      });
      await Promise.race([sent, dispatchDeadline, acknowledgementFailure]);
    } catch (error) {
      if (isAcknowledgementFailure(error)) throw error.acknowledgementError;
      this.dependencies.onCommandFailure?.(id, 'dispatch-failed');
      const dispatchError =
        error instanceof WagoCommandError
          ? error
          : new WagoCommandError(`Failed to publish WAGO command: ${String(error)}`, 'transport-dispatch');
      this.reject(id, dispatchError);
      await acknowledgement.catch(() => undefined);
      throw dispatchError;
    } finally {
      clearTimeout(dispatchTimer);
    }
    await acknowledgement;
  }

  async validate(config: Record<string, unknown>, manual = false) {
    return (await this.check(config, manual)).errors;
  }

  /**
   * Checks a command against the applied configuration: its output channel must still exist and still be able to run
   * the operation. Renames and other configuration changes keep a command valid. `revision` is the applied revision
   * a valid command was checked against.
   */
  protected async check(
    config: Record<string, unknown>,
    manual: boolean,
  ): Promise<{ errors: CommandFieldError[]; revision?: number }> {
    const invalid = (field: string, message: string) => ({ errors: [{ field, message }] });
    const parsed = this.parse(config, manual);
    if ('errors' in parsed) return parsed;
    const { controllerId, channelId, action, expectedConfigurationRevision } = parsed.value;
    const controller = await this.dependencies.controllers().get(controllerId);
    if (!controller || controller.trustState !== 'claimed')
      return invalid('controllerId', 'Select a claimed WAGO controller.');
    const revision = await this.dependencies.appliedRevision(controllerId);
    if (!revision) return invalid('controllerId', 'The controller has no applied configuration revision.');
    if (manual && revision.revision !== expectedConfigurationRevision)
      return invalid(
        'expectedConfigurationRevision',
        'The controller configuration changed. Reload the page and try again.',
      );
    const snapshot = JSON.parse(revision.snapshot) as WagoConfigurationSnapshot;
    const channelError = commandActionError(
      snapshot.logicalChannels.find((item) => item.id === channelId),
      action,
      manual,
    );
    if (channelError) return invalid(channelError.field, channelError.message);
    return { errors: [], revision: revision.revision };
  }
}
