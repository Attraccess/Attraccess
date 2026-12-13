// Carries out the actions of a device: sends one profile command through the command service, which sends it exactly
// once, and follows it to what the device confirmed. An action that cannot be sent is refused with the reason.
import type { DeviceActionOutcome, DeviceActionRequest, DeviceActionResult } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import {
  isProfileKey,
  profileDefinition,
  toWireArguments,
  type CommandDefinition,
  type CommandOutcomeView,
  type CommandRefusalReason,
  type ProfileDefinition,
} from '../../shared/profiles';
import { MatterCommandService } from '../commands/command.service';
import { CommandRefusedError } from '../commands/refusal';
import { MatterCommandRegistry } from '../commands/registry';
import { toShown } from './describe-arguments';

/** Refusals that say the device could not be reached, rather than that it must not or cannot do it. */
const UNREACHABLE: ReadonlySet<CommandRefusalReason> = new Set<CommandRefusalReason>([
  'device_unreachable',
  'device_stale',
  'sidecar_unavailable',
]);

/** Beyond what the command service takes by itself, so that its own answer comes first. */
const MARGIN_SECONDS = 5;

type Command = { endpointId: number; profile: ProfileDefinition; command: CommandDefinition };

function commandOf({ part, action }: DeviceActionRequest): Command | null {
  const [profileKey, commandId] = action.split('.');
  if (!/^\d+$/.test(part) || !isProfileKey(profileKey)) return null;
  const profile = profileDefinition(profileKey);
  const command = profile.commands.find(({ id }) => id === commandId);
  return command ? { endpointId: Number(part), profile, command } : null;
}

@Injectable()
export class MatterDeviceControlService {
  constructor(
    @Inject(MatterCommandService) private readonly commands: MatterCommandService,
    @Inject(MatterCommandRegistry) private readonly registry: Pick<MatterCommandRegistry, 'get'>,
  ) {}

  /** How long an action may take until its outcome is known. */
  readonly seconds = (commandTimeoutMs?: number): number =>
    Math.ceil(this.commands.settleBudgetMs(commandTimeoutMs) / 1000) + MARGIN_SECONDS;

  async execute(request: DeviceActionRequest): Promise<DeviceActionResult> {
    const target = commandOf(request);
    if (!target) return { outcome: 'refused', reason: 'unknown_command' };
    try {
      return this.resultOf(await this.send(request, target));
    } catch (error) {
      if (error instanceof CommandRefusedError) {
        return { outcome: UNREACHABLE.has(error.reason) ? 'unreachable' : 'refused', reason: error.reason };
      }
      // A command never remembered was never sent. One remembered may have been: its own result, open while it has none.
      const known = this.commands.get(request.executionId);
      return known ? this.resultOf(known) : { outcome: 'refused', reason: 'unexpected_error' };
    }
  }

  private async send(
    { deviceId, arguments: given, executionId, correlationId, flow, origin }: DeviceActionRequest,
    { endpointId, profile, command }: Command,
  ): Promise<CommandOutcomeView | null> {
    const sent = await this.commands.execute({
      commandId: executionId,
      nodeId: deviceId,
      endpointId,
      profileKey: profile.key,
      profileCommandId: command.id,
      args: toWireArguments(command, toShown(command, given)),
      // Whoever saved the flow or ran the test was asked there.
      confirmed: true,
      origin: origin === 'flow' ? 'flow' : 'direct',
      actor: null,
      correlationId,
      ...(flow ? { flow } : {}),
    });
    if (sent.result !== null) return sent;
    return this.commands.settled(executionId, this.commands.settleBudgetMs(profile.commandTimeoutMs));
  }

  /** Only a confirmation by the reported state is `confirmed`; what leaves open whether the device acted is never retried. */
  private resultOf(view: CommandOutcomeView | null): DeviceActionResult {
    const result = view?.result ?? null;
    const outcome = ((): DeviceActionOutcome => {
      switch (result) {
        case 'confirmed':
          return 'confirmed';
        case 'not_sent':
          return 'refused';
        case 'rejected':
        case 'contradicted':
          return 'rejected';
        default:
          return view?.acceptedAt && this.cannotConfirm(view.commandId) ? 'sent' : 'unconfirmed';
      }
    })();
    if (outcome === 'confirmed' || outcome === 'sent') return { outcome };
    return { outcome, reason: view?.rejectedStatus ?? view?.reason ?? result };
  }

  /** Nothing on the device shows what this command does: the device took it, and nobody can know more. */
  private cannotConfirm(commandId: string): boolean {
    return this.registry.get(commandId)?.stateKeys.length === 0;
  }
}
