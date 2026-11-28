import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { outputBehavior, supportsOutputAction } from '../../channel-behavior';
import { type WagoConfigurationSnapshot } from '../configuration/model';
import { commandTopic, parseControllerJson } from '../protocol/index';
import { WagoConfigurationRevision } from '../configuration/revision.entity';
import { openWagoStorage, type WagoControllerRow, type WagoStorage } from '../storage';
import { wagoFlowPreview } from '../flow/preview';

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
  completionBehavior?: unknown;
  acknowledgementTimeoutSeconds?: unknown;
  failureBehavior?: unknown;
};

export class WagoCommandError extends Error {
  constructor(
    message: string,
    readonly kind: 'transport-dispatch' | 'acknowledgement-timeout' | 'controller-rejection',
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

  protected cached<T>(context: Map<string, unknown>, key: string, load: () => Promise<T>): Promise<T> {
    const cached = context.get(key) as Promise<T> | undefined;
    if (cached) return cached;
    const value = load();
    context.set(key, value);
    return value;
  }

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

  /** Errors in the optional settings of a command: how it completes and what a failure does. */
  private optionErrors(config: WagoCommandConfig): Array<{ field: string; message: string; value?: unknown }> {
    const errors: Array<{ field: string; message: string; value?: unknown }> = [];
    const parsedTimeout = positiveInteger(config.acknowledgementTimeoutSeconds);
    if (
      config.completionBehavior !== undefined &&
      config.completionBehavior !== 'dispatch' &&
      config.completionBehavior !== 'acknowledged'
    )
      errors.push({
        field: 'completionBehavior',
        message: 'Completion must be publish only or wait for acknowledgement.',
        value: config.completionBehavior,
      });
    if (!positiveInteger(config.acknowledgementTimeoutSeconds) && config.acknowledgementTimeoutSeconds !== undefined)
      errors.push({
        field: 'acknowledgementTimeoutSeconds',
        message: 'Acknowledgement timeout must be a positive number of seconds.',
        value: config.acknowledgementTimeoutSeconds,
      });
    if (parsedTimeout !== undefined && parsedTimeout > MAX_COMMAND_TIMEOUT_SECONDS)
      errors.push({
        field: 'acknowledgementTimeoutSeconds',
        message: `Acknowledgement timeout must not exceed ${MAX_COMMAND_TIMEOUT_SECONDS} seconds.`,
        value: config.acknowledgementTimeoutSeconds,
      });
    if (
      config.failureBehavior !== undefined &&
      !['fail-flow', 'failure-output', 'log-and-continue'].includes(config.failureBehavior as string)
    )
      errors.push({
        field: 'failureBehavior',
        message: 'Select a supported failure policy.',
        value: config.failureBehavior,
      });
    return errors;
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
          completionBehavior: 'dispatch' | 'acknowledged';
          acknowledgementTimeoutSeconds: number;
        };
      }
    | { errors: Array<{ field: string; message: string; value?: unknown }> } {
    const errors: Array<{ field: string; message: string; value?: unknown }> = [];
    const controllerId = positiveInteger(config.controllerId);
    // Flow nodes name their channel only; nodes saved earlier still carry a revision, which is ignored.
    const expectedConfigurationRevision = manual ? positiveInteger(config.expectedConfigurationRevision) : undefined;
    const channelId = typeof config.channelId === 'string' && config.channelId.trim() ? config.channelId : undefined;
    const action =
      config.action === 'set' || config.action === 'pulse' || (manual && config.action === 'release')
        ? config.action
        : undefined;
    const completionBehavior = config.completionBehavior === 'dispatch' ? 'dispatch' : 'acknowledged';
    const parsedTimeout = positiveInteger(config.acknowledgementTimeoutSeconds);
    const acknowledgementTimeoutSeconds = parsedTimeout ?? DEFAULT_COMMAND_TIMEOUT_SECONDS;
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
    errors.push(...this.optionErrors(config));
    if (errors.length) return { errors };
    return {
      value: {
        controllerId: controllerId as number,
        channelId: channelId as string,
        action: action as 'set' | 'pulse',
        ...(action === 'set' ? { value: config.value as boolean } : {}),
        ...(manual ? { expectedConfigurationRevision } : {}),
        completionBehavior,
        acknowledgementTimeoutSeconds,
      },
    };
  }

  /**
   * Lists command nodes of other owners that control the same channel. A resource flow is owned by its
   * resource, a global flow by itself. NULL owner columns must be matched explicitly: `<>` skips them.
   */
  protected async references(
    controllerId: number,
    channelId: string,
    resourceId: number | null,
    flowId: number | null = null,
  ): Promise<string[]> {
    const nodes = await this.dependencies.context.hostData.flows.findNodes({
      type: 'plugin.wago.command',
      dataEquals: { controllerId, channelId },
      ...(flowId !== null ? { excludeFlowId: flowId } : resourceId !== null ? { excludeResourceId: resourceId } : {}),
    });
    // A global flow is named for the reader; the id is only the fallback.
    return nodes.map((node) =>
      node.flowId !== null && node.flowId !== undefined
        ? `global flow ${node.flowName ? JSON.stringify(node.flowName) : node.flowId} / node ${node.id}`
        : `resource ${node.resourceId} / node ${node.id}`,
    );
  }

  destroy(): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new WagoCommandError('WAGO command cancelled during shutdown', 'transport-dispatch'));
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

  async execute(config: Record<string, unknown>, commandId = randomUUID(), source?: 'manual'): Promise<void> {
    const { errors, revision } = await this.check(config, new Map(), source === 'manual');
    if (errors.length)
      throw new WagoCommandError(errors.map((error) => error.message).join(' '), 'controller-rejection');
    const parsed = this.parse(config, source === 'manual');
    if ('errors' in parsed)
      throw new WagoCommandError(parsed.errors.map((error) => error.message).join(' '), 'controller-rejection');
    const { controllerId, channelId, action, value, completionBehavior, acknowledgementTimeoutSeconds } = parsed.value;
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
    const acknowledgement =
      completionBehavior === 'acknowledged'
        ? this.waitForAcknowledgement(id, controllerId, acknowledgementTimeoutSeconds)
        : undefined;
    // Observe rejection immediately: publication can stall after the controller rejects or times out.
    const acknowledgementFailure = acknowledgement
      ? new Promise<never>((_resolve, reject) =>
          acknowledgement.then(
            () => undefined,
            (error) => reject({ acknowledgementError: error }),
          ),
        )
      : undefined;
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
      await Promise.race([publication, dispatchDeadline, ...(acknowledgementFailure ? [acknowledgementFailure] : [])]);
    } catch (error) {
      if (isAcknowledgementFailure(error)) throw error.acknowledgementError;
      this.dependencies.onCommandFailure?.(id, 'dispatch-failed');
      const dispatchError =
        error instanceof WagoCommandError
          ? error
          : new WagoCommandError(`Failed to publish WAGO command: ${String(error)}`, 'transport-dispatch');
      this.reject(id, dispatchError);
      if (acknowledgement) await acknowledgement.catch(() => undefined);
      throw dispatchError;
    } finally {
      clearTimeout(dispatchTimer);
    }
    await acknowledgement;
  }

  async validate(config: Record<string, unknown>, validationContext = new Map<string, unknown>(), manual = false) {
    return (await this.check(config, validationContext, manual)).errors;
  }

  /**
   * Checks a command against the applied configuration: its output channel must still exist and still be able to run
   * the operation. Renames and other configuration changes keep a command valid. `revision` is the applied revision
   * a valid command was checked against.
   */
  protected async check(
    config: Record<string, unknown>,
    validationContext: Map<string, unknown>,
    manual: boolean,
  ): Promise<{ errors: Array<{ field: string; message: string; value?: unknown }>; revision?: number }> {
    const invalid = (field: string, message: string) => ({ errors: [{ field, message }] });
    const parsed = this.parse(config, manual);
    if ('errors' in parsed) return parsed;
    const { controllerId, channelId, action, expectedConfigurationRevision } = parsed.value;
    const controller = await this.cached(validationContext, `wago-controller:${controllerId}`, () =>
      this.dependencies.controllers().get(controllerId),
    );
    if (!controller || controller.trustState !== 'claimed')
      return invalid('controllerId', 'Select a claimed WAGO controller.');
    const revision = await this.cached(validationContext, `wago-applied-revision:${controllerId}`, () =>
      this.dependencies.appliedRevision(controllerId),
    );
    if (!revision) return invalid('controllerId', 'The controller has no applied configuration revision.');
    if (manual && revision.revision !== expectedConfigurationRevision)
      return invalid(
        'expectedConfigurationRevision',
        'The controller configuration changed. Reload the controller and try again.',
      );
    const snapshot = JSON.parse(revision.snapshot) as WagoConfigurationSnapshot;
    const channel = snapshot.logicalChannels.find((item) => item.id === channelId);
    if (!channel) return invalid('channelId', 'The selected Logical Channel no longer exists.');
    if (!channel.capabilities.includes('output') || channel.enabled === false)
      return invalid('channelId', 'The selected Logical Channel no longer supports output commands.');
    if (action !== 'release' && !supportsOutputAction(channel, action))
      return invalid(
        'action',
        outputBehavior(channel) === 'pulsed'
          ? action === 'set'
            ? 'This channel is configured as pulsed. Reopen this node and explicitly select Trigger pulse, or change the channel to switched behavior and publish it.'
            : 'This pulsed channel has invalid pulse settings. Correct and publish its controller configuration.'
          : 'This channel is configured as switched. Reopen this node and explicitly select Turn on / turn off, or change the channel to pulsed behavior and publish it.',
      );
    return { errors: [], revision: revision.revision };
  }

  async schema(
    config: Record<string, unknown>,
    resourceId: number | null,
    previewOnly = false,
    flowId: number | null = null,
  ): Promise<Record<string, unknown>> {
    const controllerId = positiveInteger(config.controllerId);
    const controllers =
      previewOnly && !controllerId
        ? []
        : await this.dependencies.controllers().find({
            where: { trustState: 'claimed', ...(previewOnly ? { id: controllerId } : {}) },
            orderBy: [{ field: 'name', direction: 'asc' }],
          });
    const revision = controllerId ? await this.dependencies.appliedRevision(controllerId) : null;
    const snapshot = revision ? (JSON.parse(revision.snapshot) as WagoConfigurationSnapshot) : null;
    const channelId = typeof config.channelId === 'string' ? config.channelId : undefined;
    const outputChannels = snapshot?.logicalChannels.filter((item) => item.capabilities.includes('output')) ?? [];
    const names = await this.channelNames(controllerId, revision, previewOnly);
    if (previewOnly)
      return {
        dynamic: true,
        type: 'object',
        properties: {},
        preview: wagoFlowPreview(
          config,
          'command',
          controllers.find((item) => item.id === controllerId),
          snapshot,
          names,
        ),
      };
    const channel = outputChannels.find((item) => item.id === channelId);
    const references =
      channelId && controllerId ? await this.references(controllerId, channelId, resourceId, flowId) : [];
    const properties: Record<string, unknown> = {
      controllerId: {
        type: 'number',
        title: 'Controller',
        enum: controllers.map((controller) => controller.id),
        oneOf: controllers.map((controller) => ({
          const: controller.id,
          title: controller.name ?? controller.hardwareId,
        })),
        refreshesSchema: true,
        description:
          controllerId && !revision
            ? 'Publish a configuration and wait for the controller to apply it before authoring commands.'
            : undefined,
      },
    };
    if (controllerId && revision && snapshot) {
      properties.channelId = {
        type: 'string',
        title: 'Logical Channel',
        oneOf: outputChannels.map((item) => ({
          const: item.id,
          title: typeof names[item.id] === 'string' ? names[item.id] : `${item.id} (${item.profile})`,
        })),
        refreshesSchema: true,
        description: references.length
          ? `Also controlled by flow node${references.length === 1 ? '' : 's'}: ${references.join(', ')}. Reuse is allowed.`
          : outputChannels.length
            ? undefined
            : 'This applied configuration has no output channels. Add an output and publish it first.',
      };
    }
    if (channel) {
      const pulsed = outputBehavior(channel) === 'pulsed';
      const action = pulsed ? 'pulse' : 'set';
      properties.action = {
        type: 'string',
        title: 'Operation',
        oneOf: [{ const: action, title: pulsed ? 'Trigger pulse' : 'Turn on / turn off' }],
        // Never silently reinterpret an existing incompatible flow action.
        ...(config.action === undefined ? { default: action } : {}),
        refreshesSchema: true,
        description: pulsed
          ? channel.pulse
            ? `Turns on for ${channel.pulse.durationMs} ms, then off automatically. Change the duration in the controller configuration.`
            : 'This pulsed channel is missing its duration. Correct and publish its controller configuration.'
          : 'Stays on or off until another command or the configured disconnect policy changes it.',
      };
      if (!pulsed) properties.value = { type: 'boolean', title: 'Output on', default: false };
      properties.completionBehavior = {
        type: 'string',
        title: 'Completion',
        oneOf: [
          { const: 'acknowledged', title: 'Wait for controller acknowledgement' },
          { const: 'dispatch', title: 'Publish only' },
        ],
        default: 'acknowledged',
        refreshesSchema: true,
      };
      if (config.completionBehavior !== 'dispatch')
        properties.acknowledgementTimeoutSeconds = {
          type: 'number',
          title: 'Acknowledgement timeout',
          minimum: 1,
          maximum: MAX_COMMAND_TIMEOUT_SECONDS,
          default: DEFAULT_COMMAND_TIMEOUT_SECONDS,
          unit: 'seconds',
        };
      properties.failureBehavior = {
        type: 'string',
        title: 'On failure',
        oneOf: [
          { const: 'fail-flow', title: 'Fail flow' },
          { const: 'failure-output', title: 'Use failure output' },
          { const: 'log-and-continue', title: 'Log and continue' },
        ],
        default: 'fail-flow',
      };
    }
    return {
      dynamic: true,
      type: 'object',
      preview: wagoFlowPreview(
        config,
        'command',
        controllers.find((item) => item.id === controllerId),
        snapshot,
        names,
      ),
      properties,
      required: [...new Set(['controllerId', 'channelId', 'action', ...Object.keys(properties)])],
    };
  }

  protected async channelNames(
    controllerId: number | undefined,
    revision: WagoConfigurationRevision | null,
    appliedOnly = false,
  ): Promise<Record<string, unknown>> {
    let names: Record<string, unknown> = {};
    if (controllerId) {
      const draft = appliedOnly
        ? null
        : await openWagoStorage(this.dependencies.context).configurationDrafts.findOne({ where: { controllerId } });
      try {
        const storedNames = JSON.parse(revision?.presetProvenance ?? draft?.presetProvenance ?? 'null')?.editor?.names;
        if (storedNames && typeof storedNames === 'object' && !Array.isArray(storedNames)) names = storedNames;
      } catch {
        /* Drafts created before the visual editor have no channel labels. */
      }
    }
    return names;
  }
}
