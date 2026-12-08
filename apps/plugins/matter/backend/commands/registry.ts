// The commands in flight and recently settled. In memory only: a restart forgets them, and every outcome is in the
// audit log. Nothing here is ever sent again.
import type { DeviceFacts } from '@attraccess/matter-contract';
import { Injectable } from '@nestjs/common';
import type {
  CommandOrigin,
  CommandOutcomeView,
  CommandArgs,
  CommandResultCode,
  ProfileKey,
} from '../../shared/profiles';
import type { CommandState } from '../../shared/devices';
import type { CommandReason } from '../../shared/profiles';
import { parseJson } from './canonical';

export type CommandRecord = {
  requestId: string;
  fabricId: string;
  nodeId: string;
  endpointId: number;
  /** Who the command was for, as the device described itself when it was asked. */
  device: DeviceFacts | null;
  clusterId: number;
  commandId: number;
  /** The state keys the command changes; the first is the one whose report confirms it. */
  stateKeys: string[];
  profileKey: string;
  profileCommandId: string;
  /** Canonical JSON of the arguments as sent (clamped or moved to the device's steps, defaults filled in). */
  args: string;
  /** Canonical JSON of the arguments as requested: a repeat of the same command ID is compared with these. */
  requestArgs: string;
  origin: CommandOrigin;
  confirmed: boolean;
  requestedValue: string;
  /** Canonical JSON of other reported values that also confirm the command (Unbolt: unlocked right after). */
  alsoValues?: string[];
  /** Canonical JSON of reported values that mean the device is still on its way (a valve transitioning). */
  pendingValues?: string[];
  /** Canonical JSON of what the command implies for its second state key (On for a level above 0), if it has one. */
  impliedValue: string | null;
  requestedAt: string;
  requestedBy: number | null;
  correlationId: string;
  /** The flow run and node that sent the command, for a flow's command. */
  flow?: CommandFlowRef;
  outcome: Exclude<CommandState, 'none'>;
  acceptedAt: string | null;
  reportedAt: string | null;
  reportedValue: string | null;
  failureCode: string | null;
  rejectedAt: string | null;
  timedOutAt: string | null;
  result: CommandResultCode | null;
  reason: CommandReason | null;
  uncertainActuation: boolean;
  /** A report of a confirming value (canonical JSON) that arrived before the device's acceptance. */
  earlyReport: { at: string; value: string } | null;
  lateReport: { at: string; value: string } | null;
  /** When the first change of its state key was seen after the request (the report's time): see `explains`. */
  firstChangeAt: string | null;
};

/** The flow run and the node of the flow that sent a command. */
export type CommandFlowRef = { runId: string; nodeId: string };

/** How many commands are remembered; settled ones are forgotten first. */
export const REMEMBERED_COMMANDS = 1_000;

@Injectable()
export class MatterCommandRegistry {
  private readonly commands = new Map<string, CommandRecord>();

  get(requestId: string): CommandRecord | undefined {
    return this.commands.get(requestId);
  }

  add(record: CommandRecord): void {
    this.commands.set(record.requestId, record);
    for (const [id, command] of this.commands) {
      if (this.commands.size <= REMEMBERED_COMMANDS) return;
      if (command.result !== null) this.commands.delete(id);
    }
  }

  all(): CommandRecord[] {
    return [...this.commands.values()];
  }

  /** Commands without a result, optionally of one endpoint of a node. */
  pending(nodeId?: string, endpointId?: number): CommandRecord[] {
    return this.all().filter(
      (command) =>
        command.result === null &&
        (nodeId === undefined || command.nodeId === nodeId) &&
        (endpointId === undefined || command.endpointId === endpointId),
    );
  }

  ofEndpoint(nodeId: string, endpointId: number): CommandRecord[] {
    return this.all().filter((command) => command.nodeId === nodeId && command.endpointId === endpointId);
  }

  /**
   * Whether a command of Attraccess explains a value an endpoint reported for a state key: a command of that endpoint
   * whose effect is that state key, not refused by the device or never sent, and asking for that value (canonical JSON)
   * or one of its `also` values. `value` undefined: any value it could have caused. A pending command explains any such
   * value. A settled one, requested since `since`, explains one change only: the report that confirmed it, or else the
   * first change seen after its request. `observedAt`, the report's time, picks that change; undefined (a lock event,
   * which comes from Attraccess's own fabric) leaves the window alone to decide.
   */
  explains(
    nodeId: string,
    endpointId: number,
    stateKey: string,
    since: number,
    value?: string,
    observedAt?: string,
  ): boolean {
    return this.ofEndpoint(nodeId, endpointId).some(
      (command) =>
        command.stateKeys[0] === stateKey &&
        command.result !== 'rejected' &&
        command.result !== 'not_sent' &&
        (value === undefined || matchesRequest(command, value)) &&
        (command.result === null || (Date.parse(command.requestedAt) >= since && explainsChange(command, observedAt))),
    );
  }

  /** A change of a state key was seen on an endpoint (at `observedAt`): its commands' first change, once. */
  noteChange(nodeId: string, endpointId: number, stateKey: string, observedAt: string): void {
    for (const command of this.ofEndpoint(nodeId, endpointId)) {
      if (command.stateKeys[0] === stateKey) command.firstChangeAt ??= observedAt;
    }
  }
}

/** Whether a settled command explains the change reported at `observedAt`: see `explains`. */
function explainsChange(command: CommandRecord, observedAt: string | undefined): boolean {
  if (observedAt === undefined) return true;
  if (command.result === 'confirmed' && command.reportedAt === observedAt) return true;
  return command.firstChangeAt === null || command.firstChangeAt === observedAt;
}

/** Whether a reported value (canonical JSON) is what the command asked for. */
export const matchesRequest = (command: Pick<CommandRecord, 'requestedValue' | 'alsoValues'>, value: string) =>
  value === command.requestedValue || (command.alsoValues ?? []).includes(value);

export function commandView(command: CommandRecord): CommandOutcomeView {
  return {
    commandId: command.requestId,
    correlationId: command.correlationId,
    nodeId: command.nodeId,
    endpointId: command.endpointId,
    profileKey: command.profileKey as ProfileKey,
    command: command.profileCommandId,
    args: (parseJson(command.args) ?? {}) as CommandArgs,
    origin: command.origin,
    confirmationGiven: command.confirmed,
    requestedValue: parseJson(command.requestedValue),
    requestedAt: command.requestedAt,
    requestedBy: command.requestedBy,
    phase: command.result !== null ? 'settled' : command.acceptedAt === null ? 'requested' : 'accepted',
    result: command.result,
    reason: command.reason,
    acceptedAt: command.acceptedAt,
    rejectedAt: command.rejectedAt,
    // Also a rejection that arrived after the command already ended uncertain.
    rejectedStatus: command.rejectedAt !== null ? command.failureCode : null,
    reportedAt: command.reportedAt,
    reportedValue: parseJson(command.reportedValue),
    timedOutAt: command.timedOutAt,
    lateReport:
      command.lateReport === null
        ? null
        : {
            at: command.lateReport.at,
            value: parseJson(command.lateReport.value),
            matchesRequested: matchesRequest(command, command.lateReport.value),
          },
    uncertainActuation: command.uncertainActuation,
  };
}
