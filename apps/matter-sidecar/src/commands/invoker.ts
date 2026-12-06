import {
  COMMAND_NOT_SENT,
  DEFAULT_REQUEST_DEADLINE_MS,
  type CommandOutcomePayload,
  type CommandResult,
} from '@attraccess/matter-contract';
import type { Logger } from '../logger';
import { LATE_SETTLE_MS, withTimeout } from '../nodes/timing';
import type { PreparedInvoke, InvokeAnswer } from './device-invoke';
import { OutcomeCache } from './outcome-cache';

/** Time kept back from the caller's deadline, so the answer says `uncertain` before the request itself expires. */
const DEADLINE_MARGIN_MS = 500;

export type CommandInput = {
  requestId: string;
  endpointId: number;
  clusterId: number;
  commandId: number;
  payload: Record<string, unknown>;
  deadlineMs?: number;
};

export type InvokerOptions = {
  /** Resolves the node and builds the invoke; null when it provably cannot be sent. */
  prepare: (nodeId: string, input: CommandInput) => PreparedInvoke | null;
  fabricId: () => string | null;
  /** Publishes `command.outcome`. */
  publish: (payload: CommandOutcomePayload, correlationId: string) => void;
  logger: Logger;
  cache?: OutcomeCache;
  /** How long an invoke that outlived its reply is still listened to. */
  lateSettleMs?: number;
  now?: () => Date;
};

/**
 * Invokes commands once per request ID. Every outcome is answered to the caller and published as `command.outcome`,
 * also one that settles after the caller already heard `uncertain`. An invoke is never repeated: neither here nor for a
 * repeated request ID.
 */
export class CommandInvoker {
  readonly #cache: OutcomeCache;
  readonly #now: () => Date;

  constructor(private readonly options: InvokerOptions) {
    this.#cache = options.cache ?? new OutcomeCache();
    this.#now = options.now ?? (() => new Date());
  }

  async invoke(
    nodeId: string,
    input: CommandInput,
    correlationId: string,
    signal: AbortSignal,
  ): Promise<CommandResult> {
    const target = targetOf(nodeId, input);
    const known = this.#cache.get(input.requestId);
    // The ID of an earlier, different command: that one's outcome is not this one's, and this one is not sent.
    if (known && known.target !== target) return this.#result(input.requestId, 'failed', COMMAND_NOT_SENT);
    // Still in flight: nothing is known about its effect yet, and it is not sent a second time.
    if (known) return known.result ?? this.#result(input.requestId, 'uncertain');
    this.#cache.set(input.requestId, target, null);
    const finish = (result: CommandResult) => {
      this.#cache.set(input.requestId, target, result);
      const fabricId = this.options.fabricId();
      this.options.publish(
        { ...result, nodeId, endpointId: input.endpointId, ...(fabricId === null ? {} : { fabricId }) },
        correlationId,
      );
      return result;
    };

    let send: PreparedInvoke | null = null;
    try {
      if (!signal.aborted) send = this.options.prepare(nodeId, input);
    } catch {
      // No running controller or no such node.
      send = null;
    }
    if (!send) return finish(this.#result(input.requestId, 'failed', COMMAND_NOT_SENT));

    const budget = Math.max(1, (input.deadlineMs ?? DEFAULT_REQUEST_DEADLINE_MS) - DEADLINE_MARGIN_MS);
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), budget + (this.options.lateSettleMs ?? LATE_SETTLE_MS));
    timer.unref();
    const answer = send(abort.signal);
    void answer.finally(() => clearTimeout(timer));
    try {
      return finish(this.#fromAnswer(input.requestId, await withTimeout(answer, budget, signal)));
    } catch {
      const early = finish(this.#result(input.requestId, 'uncertain'));
      void answer.then((late) => {
        if (late.kind === 'uncertain') return;
        this.options.logger('warn', 'a command was answered after its deadline', { correlationId, answer: late.kind });
        finish(this.#fromAnswer(input.requestId, late));
      });
      return early;
    }
  }

  #fromAnswer(requestId: string, answer: InvokeAnswer): CommandResult {
    if (answer.kind === 'accepted') return this.#result(requestId, 'accepted');
    if (answer.kind === 'rejected') return this.#result(requestId, 'failed', answer.status);
    return this.#result(requestId, 'uncertain');
  }

  #result(requestId: string, outcome: CommandResult['outcome'], failureCode?: string): CommandResult {
    return {
      requestId,
      outcome,
      acceptedAt: outcome === 'accepted' ? this.#now().toISOString() : null,
      reportedAt: null,
      ...(failureCode ? { failureCode } : {}),
    };
  }
}

/** What an invoke does, for telling a reused request ID apart. The deadline is not part of it. */
const targetOf = (nodeId: string, input: CommandInput) =>
  JSON.stringify([nodeId, input.endpointId, input.clusterId, input.commandId, input.payload]);
