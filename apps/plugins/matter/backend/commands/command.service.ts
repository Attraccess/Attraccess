import {
  DEFAULT_REQUEST_DEADLINE_MS,
  MAX_REQUEST_DEADLINE_MS,
  type CommandOutcomePayload,
  type DeviceStatePayload,
} from '@attraccess/matter-contract';
import type { PluginAuditPrincipal, PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MatterConnectionService } from '../connection/connection.service';
import { MatterChangeBus } from '../devices/change-bus';
import { MatterDeviceReadService } from '../devices/live.service';
import { stateKeyFor } from '../devices/profile';
import { MatterEndpointStateService } from '../devices/state.service';
import { PLUGIN_CONTEXT } from '../plugin-context';
import type { CommandOutcomeView } from '../../shared/profiles';
import { readEvents, readFromDevice } from './attribute-read';
import { MatterCommandAuditService } from './audit.service';
import { canonicalJson } from './canonical';
import { classifyDispatchFailure } from './dispatch-failure';
import { attributeOfStateKey } from './executable';
import {
  acceptCommand,
  applySidecarOutcome,
  endInterrupted,
  observeReport,
  settleCommand,
  type CommandNotice,
} from './ledger';
import { readNode } from './node-reader';
import { CommandRefusedError } from './refusal';
import {
  commandView,
  matchesRequest,
  MatterCommandRegistry,
  type CommandFlowRef,
  type CommandRecord,
} from './registry';
import {
  IN_FLIGHT_MESSAGE,
  commandDevice,
  commandInFlight,
  stateKeysFor,
  validateCommand,
  type CommandRequest,
  type CommandTarget,
} from './validation';

export type ExecuteCommand = CommandRequest & {
  /** The client's UUID: the idempotency key and the sidecar's request ID. */
  commandId: string;
  /** Who asked, or null for the system (a flow). Authorization is the caller's job. */
  actor: PluginAuditPrincipal | null;
  correlationId?: string | null;
  /** The flow run and node, for a flow's command: written to its audit entries. */
  flow?: CommandFlowRef;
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

/**
 * Executes typed profile commands (ATT-1011), for the REST API and the command flow node. It validates, remembers the
 * request, sends it exactly once and follows it to one result, which goes to the audit log. A physical command is never
 * repeated automatically: not after a timeout, a lost connection or a restart. What is in flight lives in memory only;
 * the sidecar also refuses to send a request ID twice.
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
    @Inject(MatterDeviceReadService) private readonly reads: Pick<MatterDeviceReadService, 'node'>,
    @Inject(MatterEndpointStateService) private readonly state: Pick<MatterEndpointStateService, 'entries'>,
    @Inject(MatterCommandRegistry) private readonly registry: MatterCommandRegistry,
    @Inject(MatterCommandAuditService) private readonly audit: MatterCommandAuditService,
    @Inject(MatterChangeBus) private readonly bus: MatterChangeBus,
  ) {}

  private get connection() {
    return this.connectionService.connection;
  }

  onModuleInit(): void {
    this.unsubscribe = this.connection.onStateChange((status) => {
      if (status.state !== 'connected') this.track(this.sidecarLost());
    });
  }

  /** A stopping plugin gives what is still open its last word in the audit log. Nothing is sent again later. */
  async onModuleDestroy(): Promise<void> {
    this.unsubscribe?.();
    for (const timer of this.windows.values()) clearTimeout(timer);
    this.windows.clear();
    await this.step((notices) => {
      for (const command of this.registry.pending()) endInterrupted(command, now(), notices);
    }).catch(() => undefined);
  }

  /** Resolves when every confirmation read and connection loss under way has been recorded. For tests. */
  async idle(): Promise<void> {
    while (this.background.size > 0) await Promise.allSettled([...this.background]);
  }

  /**
   * Waits until the command has its result (confirmed, rejected, uncertain…), at most `timeoutMs`. The flow node waits
   * here; nothing is sent again. Null when the command is unknown; the pending view when the time is up.
   */
  async settled(commandId: string, timeoutMs: number, pollMs = 100): Promise<CommandOutcomeView | null> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const view = this.get(commandId);
      if (!view || view.result !== null || Date.now() >= deadline) return view;
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }

  /** How long a command may take from sending to its result: the deadline, the confirmation window and the read. */
  settleBudgetMs(deadlineMs: number = this.timings.invokeDeadlineMs): number {
    return deadlineMs + this.timings.confirmationWindowMs + this.timings.readDeadlineMs + 1_000;
  }

  get(commandId: string): CommandOutcomeView | null {
    const command = this.registry.get(commandId.toLowerCase());
    return command ? commandView(command) : null;
  }

  /**
   * Answers once the sidecar did (accepted, rejected or uncertain), without waiting for the confirmation. A repeat of
   * the same command ID and body answers with the remembered outcome and sends nothing. Throws `CommandRefusedError`
   * when nothing may be sent.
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

  /** A `command.outcome` event of the sidecar. */
  sidecarOutcome(payload: CommandOutcomePayload): Promise<void> {
    const command = this.registry.get(payload.requestId);
    // A command this plugin does not remember, or one the event places elsewhere.
    if (!command || command.nodeId !== payload.nodeId || command.endpointId !== payload.endpointId) {
      return Promise.resolve();
    }
    return this.step((notices) => applySidecarOutcome(command, payload, now(), notices));
  }

  /** A value a device reported live: it may confirm the command of that attribute, or be a late report. */
  report(payload: DeviceStatePayload, receivedAt = now()): Promise<void> {
    const stateKey = stateKeyFor(payload.clusterId, payload.attributeId);
    const commands = this.registry
      .ofEndpoint(payload.nodeId, payload.endpointId)
      .filter((command) => command.stateKeys[0] === stateKey);
    const latest = commands.at(-1);
    if (!latest || (payload.fabricId !== undefined && latest.fabricId !== payload.fabricId)) return Promise.resolve();
    return this.step((notices) => observeReport(latest, payload, receivedAt, notices));
  }

  private async executeOnce(input: ExecuteCommand): Promise<CommandOutcomeView> {
    const { commandId } = input;
    const known = this.registry.get(commandId);
    if (known) return this.replay(known, input);
    const target = await validateCommand(
      {
        registry: this.registry,
        connection: () => this.connection.status(),
        node: (nodeId) => readNode(this.reads, nodeId),
        states: (live, endpointId) => this.state.entries(live, endpointId),
      },
      input,
    );
    const command = this.claim(input, target);
    try {
      this.bus.stateChanged(command.nodeId, command.endpointId);
      await this.audit.requested(command, input.actor);
    } catch (error) {
      // Nothing was sent: the command ends here, so it does not hold its part as in flight.
      await this.step((notices) => settleCommand(command, { result: 'not_sent' }, now(), notices)).catch(
        () => undefined,
      );
      throw error;
    }
    await this.dispatch(command, target);
    await this.follow(command);
    return commandView(command);
  }

  /**
   * A repeat of a remembered command ID: the same request answers with its outcome. Compared with the arguments as they
   * were requested, not as they were sent: a value clamped or moved to the device's steps is still the same request.
   */
  private replay(command: CommandRecord, input: ExecuteCommand): CommandOutcomeView {
    const given = (input.args ?? {}) as Record<string, unknown>;
    // An argument given as undefined is not given (as when it was parsed).
    const args = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined));
    const same =
      command.nodeId === input.nodeId &&
      command.endpointId === input.endpointId &&
      command.profileKey === input.profileKey &&
      command.profileCommandId === input.profileCommandId &&
      // Stored arguments are numbers and booleans. A nested value never matches and is never walked: it is not
      // validated here, and a deeply nested one would overflow the stack.
      Object.values(args).every((value) => typeof value !== 'object') &&
      command.requestArgs === canonicalJson(args);
    if (!same) {
      throw new CommandRefusedError('command_id_conflict', 'This command ID was used for another command.');
    }
    return commandView(command);
  }

  /** Remembers the request. Synchronous: two commands that passed the checks together cannot both pass here. */
  private claim(input: ExecuteCommand, target: CommandTarget): CommandRecord {
    const stateKeys = stateKeysFor(target.executable);
    if (commandInFlight(this.registry, input.nodeId, input.endpointId, stateKeys)) {
      throw new CommandRefusedError('command_in_flight', IN_FLIGHT_MESSAGE);
    }
    const command: CommandRecord = {
      requestId: input.commandId,
      fabricId: target.live.fabricId,
      nodeId: input.nodeId,
      endpointId: input.endpointId,
      device: commandDevice(target),
      clusterId: target.clusterId,
      commandId: target.commandId,
      stateKeys,
      profileKey: target.profileKey,
      profileCommandId: target.profileCommandId,
      args: canonicalJson(target.args),
      requestArgs: canonicalJson(target.requestArgs),
      origin: input.origin,
      confirmed: input.confirmed,
      requestedValue: canonicalJson(target.requestedValue),
      alsoValues: target.executable.also.map(canonicalJson),
      pendingValues: target.executable.pending.map(canonicalJson),
      impliedValue: target.executable.implies ? canonicalJson(target.executable.implies.value(target.args)) : null,
      requestedAt: now(),
      requestedBy: input.actor?.userId ?? null,
      correlationId:
        input.correlationId && UUID.test(input.correlationId) ? input.correlationId.toLowerCase() : randomUUID(),
      ...(input.flow ? { flow: input.flow } : {}),
      outcome: 'requested',
      acceptedAt: null,
      reportedAt: null,
      reportedValue: null,
      failureCode: null,
      rejectedAt: null,
      timedOutAt: null,
      result: null,
      reason: null,
      uncertainActuation: false,
      earlyReport: null,
      lateReport: null,
      firstChangeAt: null,
    };
    this.registry.add(command);
    return command;
  }

  /** The one place a physical command (an invoke or an attribute write) is sent. */
  private send(command: CommandRecord, target: CommandTarget) {
    // A profile may give a sleepy device longer to answer; still at most the contract's limit, and never retried.
    const deadlineMs = Math.min(MAX_REQUEST_DEADLINE_MS, target.timeoutMs ?? this.timings.invokeDeadlineMs);
    const common = {
      requestId: command.requestId,
      endpointId: command.endpointId,
      clusterId: command.clusterId,
      deadlineMs,
      ...(target.executable.timed ? { timed: true } : {}),
    };
    const options = { params: { nodeId: command.nodeId }, timeoutMs: deadlineMs, correlationId: command.correlationId };
    if (target.executable.kind === 'writeAttribute') {
      const { value } = target.executable.payload(target.args, target.offeredArguments);
      return this.connection.request('attributes.write', {
        ...options,
        body: { ...common, attributeId: command.commandId, value: value as never },
      });
    }
    return this.connection.request('commands.invoke', {
      ...options,
      body: {
        ...common,
        commandId: command.commandId,
        payload: target.executable.payload(target.args, target.offeredArguments),
      },
    });
  }

  private async dispatch(command: CommandRecord, target: CommandTarget): Promise<void> {
    try {
      const answer = await this.send(command, target);
      const outcome = answer.outcome === 'requested' ? { ...answer, outcome: 'uncertain' as const } : answer;
      await this.step((notices) => applySidecarOutcome(command, outcome, now(), notices));
    } catch (error) {
      const failure = classifyDispatchFailure(error);
      await this.step((notices) => {
        // A `command.outcome` event already told of the acceptance; the lost answer changes nothing about it.
        if (command.acceptedAt !== null) return acceptCommand(command, command.acceptedAt, now(), notices);
        const reason = failure.result === 'uncertain' ? failure.reason : undefined;
        settleCommand(command, { result: failure.result, reason }, now(), notices);
      });
      return;
    }
  }

  /** An accepted command without a result waits for its report; after the window it is read once. */
  private async follow(command: CommandRecord): Promise<void> {
    if (command.result !== null || command.acceptedAt === null) return;
    if (this.connection.status().state !== 'connected') return this.sidecarLost();
    const timer = setTimeout(() => {
      this.windows.delete(command.requestId);
      this.track(this.confirm(command));
    }, this.timings.confirmationWindowMs);
    timer.unref?.();
    this.windows.set(command.requestId, timer);
  }

  /** The window ended without a matching report: one read, which is never a re-send. */
  private async confirm(command: CommandRecord): Promise<void> {
    if (command.result !== null) return;
    const stateKey = command.stateKeys[0];
    const attribute = stateKey === undefined ? undefined : attributeOfStateKey(stateKey);
    let value: unknown = null;
    let observedAt: string | null = null;
    if (attribute) {
      try {
        const read = await readFromDevice(
          this.connection,
          { nodeId: command.nodeId, endpointId: command.endpointId, attributes: [attribute] },
          this.timings.readDeadlineMs,
          command.correlationId,
        );
        // Applied like any report: a matching value confirms the command on the way.
        for (const payload of readEvents(read)) await this.report(payload);
        value =
          read.values.find(
            (entry) => entry.clusterId === attribute.clusterId && entry.attributeId === attribute.attributeId,
          )?.value ?? null;
        observedAt = read.observedAt;
      } catch {
        // Inconclusive.
      }
    }
    await this.step((notices) => {
      if (value === null) {
        const lost = this.connection.status().state !== 'connected';
        const result = lost ? 'sidecar_lost_after_acceptance' : 'unconfirmed';
        settleCommand(command, { result }, now(), notices);
        return;
      }
      const reportedValue = canonicalJson(value);
      // A device still on its way (a valve transitioning) has not answered no: the result stays open.
      const result = matchesRequest(command, reportedValue)
        ? 'confirmed'
        : (command.pendingValues ?? []).includes(reportedValue)
          ? 'unconfirmed'
          : 'contradicted';
      settleCommand(command, { result, reportedValue, reportedAt: observedAt }, now(), notices);
    });
  }

  /** Accepted commands lose their confirmation with the connection. A command still being sent ends on its own. */
  private sidecarLost(): Promise<void> {
    return this.step((notices) => {
      for (const command of this.registry.pending()) {
        if (command.acceptedAt === null) continue;
        settleCommand(command, { result: 'sidecar_lost_after_acceptance' }, now(), notices);
      }
    });
  }

  /** One step of the state machine, followed by the live signals and audit entries of what it settled. */
  private async step(work: (notices: CommandNotice[]) => void): Promise<void> {
    const notices: CommandNotice[] = [];
    work(notices);
    for (const { command } of notices) this.bus.stateChanged(command.nodeId, command.endpointId);
    await this.audit.announce(notices);
  }

  private track(work: Promise<unknown>): void {
    const tracked = work.catch(() => this.context.logger.warn?.('A Matter command outcome could not be recorded.'));
    this.background.add(tracked);
    void tracked.finally(() => this.background.delete(tracked));
  }
}

const now = () => new Date().toISOString();
