import { DEFAULT_REQUEST_DEADLINE_MS } from '@attraccess/matter-contract';
import type { PluginAuditPrincipal, PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MatterConnectionService } from '../connection/connection.service';
import { MatterStateService } from '../devices/state.service';
import { canonicalJson } from '../devices/state-machine';
import type { MatterCommand } from '../devices/entities';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage } from '../plugin-storage/access';
import type { CommandOutcomeView } from '../../shared/profiles';
import { readEvents, readFromDevice } from './attribute-read';
import { MatterCommandAuditService } from './audit.service';
import { classifyDispatchFailure } from './dispatch-failure';
import { ATTRIBUTE_OF } from './executable';
import { acceptCommand, applySidecarOutcome, endInterrupted, pendingCommands, settleCommand } from './ledger';
import { CommandRefusedError } from './refusal';
import {
  IN_FLIGHT_MESSAGE,
  commandInFlight,
  validateCommand,
  type CommandRequest,
  type CommandTarget,
} from './validation';
import { commandView } from './view';

export type ExecuteCommand = CommandRequest & {
  /** The client's UUID: the idempotency key and the sidecar's request ID. */
  commandId: string;
  /** Who asked, or null for the system (a flow). Authorization is the caller's job. */
  actor: PluginAuditPrincipal | null;
  correlationId?: string | null;
};

export type CommandTimings = {
  invokeDeadlineMs: number;
  /** How long after acceptance a matching report is awaited before the one confirmation read. */
  confirmationWindowMs: number;
  readDeadlineMs: number;
};

export const COMMAND_TIMINGS: CommandTimings = {
  invokeDeadlineMs: DEFAULT_REQUEST_DEADLINE_MS,
  confirmationWindowMs: 10_000,
  readDeadlineMs: 5_000,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Update = Parameters<MatterStateService['updateCommand']>[1];

/**
 * Executes typed profile commands (ATT-1011), for the REST API and the command flow node. It validates, records the
 * request before anything is sent, sends it exactly once and follows it to one result. A physical command is never
 * repeated automatically: not after a timeout, a lost connection or a restart.
 */
@Injectable()
export class MatterCommandService implements OnModuleInit, OnModuleDestroy {
  timings: CommandTimings = { ...COMMAND_TIMINGS };
  /** Executions in order per command ID, so a duplicate waits for the first and then reads its outcome. */
  private readonly executing = new Map<string, Promise<unknown>>();
  private readonly windows = new Map<string, NodeJS.Timeout>();
  private readonly background = new Set<Promise<unknown>>();
  private unsubscribe: (() => void) | undefined;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: MatterConnectionService,
    @Inject(MatterStateService) private readonly state: MatterStateService,
    @Inject(MatterCommandAuditService) private readonly audit: MatterCommandAuditService,
  ) {}

  private get tables() {
    return matterStorage(this.context).tables;
  }

  private get connection() {
    return this.connectionService.connection;
  }

  async onModuleInit(): Promise<void> {
    this.unsubscribe = this.connection.onStateChange((status) => {
      if (status.state !== 'connected') this.track(this.sidecarLost());
    });
    try {
      await this.closeLeftOver();
    } catch {
      this.context.logger.warn?.('Matter commands left over from before the restart could not be closed.');
    }
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    for (const timer of this.windows.values()) clearTimeout(timer);
    this.windows.clear();
  }

  /** Resolves when every confirmation read and connection loss under way has been recorded. For tests. */
  async idle(): Promise<void> {
    while (this.background.size > 0) await Promise.allSettled([...this.background]);
  }

  async get(commandId: string): Promise<CommandOutcomeView | null> {
    const command = await this.tables.commands.get(commandId.toLowerCase());
    return command ? commandView(command) : null;
  }

  /**
   * Answers once the sidecar did (accepted, rejected or uncertain), without waiting for the confirmation. A repeat of
   * the same command ID and body answers with the stored outcome and sends nothing. Throws `CommandRefusedError` when
   * nothing may be sent.
   */
  execute(input: ExecuteCommand): Promise<CommandOutcomeView> {
    const commandId = input.commandId.toLowerCase();
    const run = () => this.executeOnce({ ...input, commandId });
    const next = (this.executing.get(commandId) ?? Promise.resolve()).then(run, run);
    const tail = next.catch(() => undefined);
    this.executing.set(commandId, tail);
    void tail.then(() => {
      if (this.executing.get(commandId) === tail) this.executing.delete(commandId);
    });
    return next;
  }

  private async executeOnce(input: ExecuteCommand): Promise<CommandOutcomeView> {
    const { commandId } = input;
    const known = await this.tables.commands.get(commandId);
    if (known) return this.replay(known, input);
    const target = await validateCommand(
      {
        tables: this.tables,
        connection: () => this.connection.status(),
        state: (endpointRef) => this.state.read(endpointRef),
      },
      input,
    );
    const correlationId =
      input.correlationId && UUID.test(input.correlationId) ? input.correlationId.toLowerCase() : randomUUID();
    if (!(await this.claim(input, target, correlationId))) {
      return this.replay((await this.tables.commands.get(commandId)) as MatterCommand, input);
    }
    const recorded = (await this.tables.commands.get(commandId)) as MatterCommand;
    await this.audit.requested(recorded, input.actor);
    await this.dispatch(target, commandId, correlationId);
    await this.follow(commandId);
    return commandView((await this.tables.commands.get(commandId)) as MatterCommand);
  }

  private replay(command: MatterCommand, input: ExecuteCommand): CommandOutcomeView {
    const args = input.args ?? {};
    const same =
      command.endpointRef === input.endpointRef.toLowerCase() &&
      command.profileKey === input.profileKey &&
      command.profileCommandId === input.profileCommandId &&
      // Stored arguments are numbers and booleans. A nested value never matches and is never walked: it is not
      // validated here, and a deeply nested one would overflow the stack.
      Object.values(args).every((value) => typeof value !== 'object') &&
      (command.args ?? '{}') === canonicalJson(args);
    if (!same) {
      throw new CommandRefusedError('command_id_conflict', 'This command ID was used for another command.');
    }
    return commandView(command);
  }

  private claim(input: ExecuteCommand, target: CommandTarget, correlationId: string): Promise<boolean> {
    const { executable } = target;
    const implied = executable.implies && {
      stateKey: executable.implies.stateKey,
      value: executable.implies.value(target.args),
    };
    const stateKeys = implied ? [executable.stateKey, implied.stateKey] : [executable.stateKey];
    return this.state.claimRequest(
      {
        endpointRef: target.endpoint.id,
        stateKey: executable.stateKey,
        implied,
        clusterId: target.clusterId,
        commandId: target.commandId,
        value: target.requestedValue,
        requestedBy: input.actor?.userId ?? null,
        requestId: input.commandId,
        correlationId,
        profileKey: target.profileKey,
        profileCommandId: target.profileCommandId,
        args: target.args,
        origin: input.origin,
        confirmed: input.confirmed,
      },
      new Date().toISOString(),
      // Again inside the insert's transaction: two different commands may have passed the check above together.
      async (tables) => {
        if (await commandInFlight(tables, target.endpoint.id, stateKeys)) {
          throw new CommandRefusedError('command_in_flight', IN_FLIGHT_MESSAGE);
        }
      },
    );
  }

  /** The one place a physical command is sent. */
  private async dispatch(target: CommandTarget, requestId: string, correlationId: string): Promise<void> {
    const { invokeDeadlineMs } = this.timings;
    let answer;
    try {
      answer = await this.connection.request('commands.invoke', {
        params: { nodeId: target.node.nodeId },
        body: {
          requestId,
          endpointId: target.endpoint.endpointId,
          clusterId: target.clusterId,
          commandId: target.commandId,
          payload: target.executable.payload(target.args),
          deadlineMs: invokeDeadlineMs,
        },
        timeoutMs: invokeDeadlineMs,
        correlationId,
      });
    } catch (error) {
      const failure = classifyDispatchFailure(error);
      await this.update(requestId, async (tables, command, notices) => {
        // A `command.outcome` event already told of the acceptance; the lost answer changes nothing about it.
        if (command.acceptedAt !== null) return acceptCommand(tables, command, command.acceptedAt, now(), notices);
        const reason = failure.result === 'uncertain' ? failure.reason : undefined;
        await settleCommand(tables, command, { result: failure.result, reason }, now(), notices);
      });
      return;
    }
    // Outside the try: failing to store the answer is no failure to send. Applying it is idempotent, so it is stored
    // once more (the command must leave `requested`, or nothing follows it and its endpoint stays blocked); only when
    // that fails too does the error pass, and a restart closes the command.
    const sidecarAnswer = answer;
    const store = () =>
      this.update(requestId, (tables, command, notices) => {
        const outcome =
          sidecarAnswer.outcome === 'requested' ? { ...sidecarAnswer, outcome: 'uncertain' as const } : sidecarAnswer;
        return applySidecarOutcome(tables, command, outcome, now(), notices);
      });
    try {
      await store();
    } catch {
      this.context.logger.warn?.('The answer to a Matter command could not be stored; trying once more.');
      await store();
    }
  }

  /** An accepted command without a result waits for its report; after the window it is read once. */
  private async follow(commandId: string): Promise<void> {
    const command = await this.tables.commands.get(commandId);
    if (!command || command.result !== null || command.acceptedAt === null) return;
    if (this.connection.status().state !== 'connected') return this.sidecarLost();
    const timer = setTimeout(() => {
      this.windows.delete(commandId);
      this.track(this.confirm(commandId));
    }, this.timings.confirmationWindowMs);
    timer.unref?.();
    this.windows.set(commandId, timer);
  }

  /** The window ended without a matching report: one read, which is never a re-send. */
  private async confirm(commandId: string): Promise<void> {
    const command = await this.tables.commands.get(commandId);
    if (!command || command.result !== null) return;
    const attribute = ATTRIBUTE_OF[command.stateKey ?? ''];
    const endpoint = await this.tables.endpoints.get(command.endpointRef);
    const node = endpoint ? await this.tables.nodes.get(endpoint.nodeRef) : null;
    let value: unknown = null;
    let observedAt: string | null = null;
    if (attribute && endpoint && node) {
      try {
        const read = await readFromDevice(
          this.connection,
          { nodeId: node.nodeId, endpointId: endpoint.endpointId, attributes: [attribute] },
          this.timings.readDeadlineMs,
          command.correlationId ?? undefined,
        );
        // Applied like any report: a matching value confirms the command on the way.
        await this.state.ingest(readEvents(read));
        value = read.values.find((entry) => entry.attributeId === attribute.attributeId)?.value ?? null;
        observedAt = read.observedAt;
      } catch {
        // Inconclusive.
      }
    }
    await this.update(commandId, async (tables, current, notices) => {
      if (current.result !== null) return;
      if (value === null) {
        const lost = this.connection.status().state !== 'connected';
        const result = lost ? 'sidecar_lost_after_acceptance' : 'unconfirmed';
        await settleCommand(tables, current, { result }, now(), notices);
        return;
      }
      const reportedValue = canonicalJson(value);
      const result = reportedValue === current.requestedValue ? 'confirmed' : 'contradicted';
      await settleCommand(tables, current, { result, reportedValue, reportedAt: observedAt }, now(), notices);
    });
  }

  /** Accepted commands lose their confirmation with the connection. A command still being sent ends on its own. */
  private async sidecarLost(): Promise<void> {
    for (const command of await pendingCommands(this.tables)) {
      if (command.acceptedAt === null) continue;
      await this.update(command.requestId, async (tables, current, notices) => {
        await settleCommand(tables, current, { result: 'sidecar_lost_after_acceptance' }, now(), notices);
      });
    }
  }

  /** After a restart nothing follows the pending commands any more. None of them is sent again. */
  private async closeLeftOver(): Promise<void> {
    for (const command of await pendingCommands(this.tables)) {
      await this.update(command.requestId, (tables, current, notices) =>
        endInterrupted(tables, current, now(), notices),
      );
    }
  }

  private update(requestId: string, work: Update): Promise<void> {
    return this.state.updateCommand(requestId, work);
  }

  private track(work: Promise<unknown>): void {
    const tracked = work.catch(() => this.context.logger.warn?.('A Matter command outcome could not be recorded.'));
    this.background.add(tracked);
    void tracked.finally(() => this.background.delete(tracked));
  }
}

const now = () => new Date().toISOString();
