// The control node: does one action on one or several parts of a device, once. The run repeats nothing: not after a
// timeout, not after a restart. What an action sets for good is remembered, and `DeviceRecoveryService` puts it back when
// the device returns after an interruption. The parts are asked side by side and the worst outcome counts.
import { deviceReasonText } from '@attraccess/application-models';
import type {
  DeviceAction,
  DeviceActionOutcome,
  DeviceActionRequest,
  DeviceDescription,
  DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import { Injectable, Logger } from '@nestjs/common';
import type { FlowFailureKind } from '../../resources/flows/node-executors/node-executor.interface';
import { DesiredStateLedger, type FlowActionScope } from '../desired-state/desired-state-ledger.service';
import type { StateEffect } from '../desired-state/desired-state-store.port';
import { effectsUnfit } from '../desired-state/state-effects';
import { DeviceNodeFailure, GONE, NOT_CONFIGURED } from '../errors';
import { isDone, judgedOutcome, worstOutcome } from '../model/action-outcome';
import { argumentValues, configuredArguments, InvalidArgumentError } from '../model/arguments';
import { within } from '../model/deadline';
import { partOf } from '../model/device-model';
import { flowCorrelationId } from '../model/execution-id';
import { actionKeyOf, deviceRefOf, labelOf, partKeysOf, type Config, type DeviceRef } from '../model/node-config';
import { deviceResult, type ControlResult, type PartResult } from '../model/node-result';
import { DeviceProviderRegistry, DeviceProviderUnavailableError } from '../provider-registry.service';

/** How long looking the device up may take before nothing is sent. */
const LOOK_UP_MS = 10_000;

const FAILURE_KINDS: Partial<Record<DeviceActionOutcome, FlowFailureKind>> = {
  unconfirmed: 'acknowledgement-timeout',
  rejected: 'controller-rejection',
  unreachable: 'transport-dispatch',
};

const OUTCOME_TEXTS: Record<DeviceActionOutcome, string> = {
  confirmed: 'did the action',
  sent: 'was told to do the action',
  rejected: 'rejected the action',
  unconfirmed: 'did not confirm the action; it may have done it',
  refused: 'was not told to do the action',
  unreachable: 'could not be reached',
};

export type ControlRun = {
  nodeId: string;
  /** Missing only outside the flow engine. */
  runId: string | undefined;
  compile: (template: string) => string;
  /** What the run belongs to, for what is remembered of the action. Null for a test run, which leaves no trace. */
  scope: FlowActionScope | null;
};

type Call = Pick<DeviceActionRequest, 'origin' | 'correlationId' | 'flow'> & {
  /** Of a flow whose actions are remembered. */
  scope?: FlowActionScope | null;
};
type LookedUp = { description: DeviceDescription } | { outcome: DeviceActionOutcome; reason: string };

@Injectable()
export class DeviceControlService {
  private readonly logger = new Logger(DeviceControlService.name);

  constructor(
    private readonly registry: DeviceProviderRegistry,
    private readonly ledger: DesiredStateLedger,
  ) {}

  /** Throws a `DeviceNodeFailure` unless every part did it; a missing configuration throws a plain error. */
  async control(config: Config, { nodeId, runId, compile, scope }: ControlRun): Promise<ControlResult> {
    const [device, action, parts, label] = [
      deviceRefOf(config),
      actionKeyOf(config),
      partKeysOf(config),
      labelOf(config),
    ];
    if (!device || !action || !label || parts.length === 0) throw new Error(NOT_CONFIGURED);
    const run = runId ?? crypto.randomUUID();
    const result = await this.execute(device, parts, action, configuredArguments(config, compile), {
      origin: 'flow',
      correlationId: flowCorrelationId(run),
      flow: { runId: run, nodeId },
      scope,
    });
    if (isDone(result.outcome)) return result;
    const reason = deviceReasonText(result.reason, 'en');
    // Nobody knows the name of a device that is gone; its ID tells people nothing.
    const isNamed = result.deviceName !== device.deviceId;
    const why = reason ? `: ${reason}` : '.';
    throw new DeviceNodeFailure(
      `${isNamed ? `"${result.deviceName}"` : 'The device'} ${OUTCOME_TEXTS[result.outcome]}${why}`,
      FAILURE_KINDS[result.outcome] ?? 'node-failure',
      { [label]: result },
    );
  }

  /** Does the action once on every part. Never throws: what went wrong is the outcome. */
  async execute(
    device: DeviceRef,
    parts: readonly string[],
    action: string,
    given: Readonly<Record<string, unknown>>,
    call: Call,
  ): Promise<ControlResult> {
    const found = await this.lookUp(device);
    const results = await Promise.all(
      parts.map(async (part): Promise<PartResult> =>
        'description' in found
          ? { part, ...(await this.onPart(device, found.description, part, action, given, call)) }
          : { part, ...found, data: null },
      ),
    );
    if (!('description' in found) && call.scope) {
      if (found.outcome === 'unreachable') await this.ledger.unresolved(device, parts, action, given, call.scope);
      else for (const part of parts) await this.unfit(device, part, action, given, call);
    }
    const outcome = worstOutcome(results.map((result) => result.outcome));
    const worst = results.find((result) => result.outcome === outcome) as PartResult;
    const name = 'description' in found ? found.description.name : null;
    return {
      ...deviceResult(device, name, parts.length === 1 ? parts[0] : null),
      action,
      outcome,
      reason: worst.reason,
      data: worst.data,
      ...(results.length > 1 ? { parts: results } : {}),
    };
  }

  /** Nothing is sent, but what flows set before must not count for ever. `effects` null: nobody knows what it sets. */
  private async unfit(
    device: DeviceRef,
    part: string,
    key: string,
    given: Readonly<Record<string, unknown>>,
    { origin, scope }: Call,
    effects: StateEffect[] | null = null,
  ): Promise<void> {
    if (origin === 'flow' && scope) await this.ledger.unfit(device, part, { key, effects }, given, scope);
  }

  private async lookUp({ provider, deviceId }: DeviceRef): Promise<LookedUp> {
    try {
      const { ready, notReady } = this.registry.require(provider);
      if (!ready) return { outcome: 'unreachable', reason: notReady?.en ?? 'provider_unavailable' };
      const found = await within(
        LOOK_UP_MS,
        this.registry.describe(provider, deviceId).then((description) => ({ description })),
      );
      if (!found) return { outcome: 'unreachable', reason: 'timeout' };
      return found.description ? { description: found.description } : { outcome: 'refused', reason: GONE.device };
    } catch (error) {
      if (!(error instanceof DeviceProviderUnavailableError)) throw error;
      return { outcome: 'unreachable', reason: error.message };
    }
  }

  private async onPart(
    device: DeviceRef,
    description: DeviceDescription,
    partKey: string,
    actionKey: string,
    given: Readonly<Record<string, unknown>>,
    call: Call,
  ): Promise<Omit<PartResult, 'part'>> {
    const refused = async (reason: string, effects: StateEffect[] | null = null) => {
      await this.unfit(device, partKey, actionKey, given, call, effects);
      return { outcome: 'refused' as const, reason, data: null };
    };
    const part = partOf(description, partKey);
    if (!part) return refused(GONE.part);
    const action = part.actions.find(({ key }) => key === actionKey);
    if (!action) return refused(GONE.action);
    let values: Record<string, DeviceValue>;
    try {
      values = argumentValues(action, given);
    } catch (error) {
      if (error instanceof InvalidArgumentError) return refused(error.message, effectsUnfit(action, part.states));
      throw error;
    }
    const request: DeviceActionRequest = {
      deviceId: device.deviceId,
      part: partKey,
      action: actionKey,
      arguments: values,
      origin: call.origin,
      // A new one each time: a loop in one run means to do it again.
      executionId: crypto.randomUUID(),
      correlationId: call.correlationId,
      flow: call.flow,
    };
    const send = () => this.send(device, action, request);
    if (call.origin !== 'flow') return send();
    return this.ledger.inTurn(device, part, action, values, call.scope ?? null, send);
  }

  private async send(
    device: DeviceRef,
    action: DeviceAction,
    request: DeviceActionRequest,
  ): Promise<Omit<PartResult, 'part'>> {
    try {
      const { provider } = this.registry.require(device.provider);
      const work = provider.execute(request);
      const limitMs = action.timeoutSeconds === null ? null : action.timeoutSeconds * 1_000;
      const answer = limitMs === null ? await work : await within(limitMs, work);
      if (!answer) return { outcome: 'unconfirmed', reason: 'timeout', data: null };
      return {
        outcome: judgedOutcome(action, answer.outcome),
        reason: answer.reason ?? null,
        data: answer.data ?? null,
      };
    } catch (error) {
      if (error instanceof DeviceProviderUnavailableError) {
        return { outcome: 'unreachable', reason: error.message, data: null };
      }
      // Nobody knows whether the device was told.
      this.logger.error(`The action "${request.action}" of the device ${device.deviceId} failed unexpectedly`, error);
      const reason = error instanceof Error ? error.message : String(error);
      return { outcome: 'unconfirmed', reason, data: null };
    }
  }
}
