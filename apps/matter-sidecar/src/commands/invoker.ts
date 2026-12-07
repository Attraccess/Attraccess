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
  timed?: boolean;
  deadlineMs?: number;
};

export type WriteInput = {
  requestId: string;
  endpointId: number;
  clusterId: number;
  attributeId: number;
  value: unknown;
  timed?: boolean;
  deadlineMs?: number;
};

export type InvokerOptions = {
  /** Resolves the node and builds the invoke; null when it provably cannot be sent. */
  prepare: (nodeId: string, input: CommandInput) => PreparedInvoke | null;
  /** Resolves the node and builds the attribute write; null when it provably cannot be sent. */
  prepareWrite?: (nodeId: string, input: WriteInput) => PreparedInvoke | null;
  fabricId: () => string | null;
  /** Publishes `command.outcome`. */
  publish: (payload: CommandOutcomePayload, correlationId: string) => void;
  logger: Logger;
  cache?: OutcomeCache;
  /** How long an invoke that outlived its reply is still listened to. */
  lateSettleMs?: number;
  now?: () => Date;
};

/** What one request asks of the device, for the shared request-ID cache. */
type Action = {
  requestId: string;
  endpointId: number;
  deadlineMs?: number;
  /** Tells a reused request ID apart: an invoke and a write never share one. */
  target: string;
  prepare: () => PreparedInvoke | null;
};

/**
 * Invokes commands and writes attributes once per request ID. Every outcome is answered to the caller and published
 * as `command.outcome`, also one that settles after the caller already heard `uncertain`. Nothing is ever sent twice:
 * neither here nor for a repeated request ID.
 */
export class CommandInvoker {
  readonly #cache: OutcomeCache;
  readonly #now: () => Date;

  constructor(private readonly options: InvokerOptions) {
    this.#cache = options.cache ?? new OutcomeCache();
    this.#now = options.now ?? (() => new Date());
  }

  invoke(nodeId: string, input: CommandInput, correlationId: string, signal: AbortSignal): Promise<CommandResult> {
    return this.#run(
      nodeId,
      {
        ...input,
        target: JSON.stringify(['invoke', nodeId, input.endpointId, input.clusterId, input.commandId, input.payload]),
        prepare: () => this.options.prepare(nodeId, input),
      },
      correlationId,
      signal,
    );
  }

  write(nodeId: string, input: WriteInput, correlationId: string, signal: AbortSignal): Promise<CommandResult> {
    const prepareWrite = this.options.prepareWrite;
    return this.#run(
      nodeId,
      {
        ...input,
        target: JSON.stringify(['write', nodeId, input.endpointId, input.clusterId, input.attributeId, input.value]),
        prepare: () => (prepareWrite ? prepareWrite(nodeId, input) : null),
      },
      correlationId,
      signal,
    );
  }

  async #run(nodeId: string, input: Action, correlationId: string, signal: AbortSignal): Promise<CommandResult> {
    const { target } = input;
    const known = this.#cache.get(input.requestId);
    // The ID of an earlier, different request: that one's outcome is not this one's, and this one is not sent.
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
      if (!signal.aborted) send = input.prepare();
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
