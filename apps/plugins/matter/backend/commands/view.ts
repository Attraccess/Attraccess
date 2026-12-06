import type {
  CommandArgs,
  CommandOrigin,
  CommandOutcomeView,
  CommandReason,
  CommandResultCode,
  ProfileKey,
} from '../../shared/profiles';
import type { MatterCommand } from '../devices/entities';

export function parseJson(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

const phaseOf = (command: MatterCommand): CommandOutcomeView['phase'] => {
  if (command.result !== null) return 'settled';
  return command.acceptedAt === null ? 'requested' : 'accepted';
};

export function commandView(command: MatterCommand): CommandOutcomeView {
  return {
    commandId: command.requestId,
    correlationId: command.correlationId,
    endpointRef: command.endpointRef,
    profileKey: command.profileKey as ProfileKey | null,
    command: command.profileCommandId,
    args: (parseJson(command.args) ?? {}) as CommandArgs,
    origin: (command.origin ?? 'direct') as CommandOrigin,
    confirmationGiven: command.confirmed === true,
    requestedValue: parseJson(command.requestedValue),
    requestedAt: command.requestedAt,
    requestedBy: command.requestedBy,
    phase: phaseOf(command),
    result: command.result as CommandResultCode | null,
    reason: command.reason as CommandReason | null,
    acceptedAt: command.acceptedAt,
    rejectedAt: command.rejectedAt,
    // Also a rejection that arrived after the command already ended uncertain.
    rejectedStatus: command.rejectedAt !== null ? command.failureCode : null,
    reportedAt: command.reportedAt,
    reportedValue: parseJson(command.reportedValue),
    timedOutAt: command.timedOutAt,
    lateReport:
      command.lateReportAt === null
        ? null
        : {
            at: command.lateReportAt,
            value: parseJson(command.lateReportValue),
            matchesRequested: command.lateReportValue === command.requestedValue,
          },
    uncertainActuation: command.uncertainActuation === true,
  };
}
