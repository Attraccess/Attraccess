// Whether an answer at a new address may move a known Shelly there. `GET /shelly` proves nothing: anybody on the network
// can name the hardware ID of another device, and would be sent its password. So a device that still answers at the
// address it is known at stays there; only one that is gone from it is followed by itself.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { DeviceRegistryService, type IdentifiedDevice } from '../registry/service';
import type { ProbeResult } from '../types';
import { ShellyProbeService } from './probe.service';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');
const OLD_ADDRESS_TIMEOUT_MS = 3000;

export interface Claim {
  ipAddress: string;
  result: ProbeResult;
}

/** Who answered at an address just now; null when nobody did. */
export type Answers = Map<string, ProbeResult | null>;

@Injectable()
export class AddressClaims {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(ShellyProbeService) private readonly probe: ShellyProbeService,
  ) {}

  /** The known device that stays where it is although the claim names it; null when the claim may be recorded. */
  async contradicts({ ipAddress, result }: Claim, answers: Answers = new Map()): Promise<IdentifiedDevice | null> {
    if (!result.hardwareId) return null;
    const known = await this.registry.findByHardwareId(result.hardwareId);
    if (!known || known.ipAddress === ipAddress) return null;
    // No device changes its generation.
    if (known.generation !== result.generation) return known;
    const answer = await this.answerAt(known.ipAddress, answers);
    return answer?.hardwareId === known.hardwareId ? known : null;
  }

  private async answerAt(ipAddress: string, answers: Answers): Promise<ProbeResult | null> {
    if (!answers.has(ipAddress)) {
      answers.set(ipAddress, await this.probe.probe(ipAddress, OLD_ADDRESS_TIMEOUT_MS).catch(() => null));
    }
    return answers.get(ipAddress) ?? null;
  }

  /** Tells the administrator, on the record and in the log, once while nothing changes. Returns what it said. */
  async report(
    known: IdentifiedDevice,
    ipAddress: string,
    record: { id: number; lastProbeError: string | null } = known,
  ): Promise<string> {
    const problem =
      `The device at ${ipAddress} says it is "${known.name}" (${known.hardwareId}), which stays at ` +
      `${known.ipAddress}. If it really moved, add it by hand with its new address.`;
    if (record.lastProbeError === problem) return problem;
    this.context.logger.warn?.(problem);
    await this.registry.noteProblem(record.id, problem);
    return problem;
  }
}
