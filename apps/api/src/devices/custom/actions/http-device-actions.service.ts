// Does one action of an HTTP device, once. What is known about it decides the outcome; nothing is sent again.
import type { HttpDeviceAction, HttpDeviceDefinition } from '@attraccess/application-models';
import type { DeviceActionResult } from '@attraccess/plugins-backend-sdk';
import { Injectable, Logger } from '@nestjs/common';
import { EncryptionService } from '../../../encryption/encryption.service';
import { httpCall, type HttpCall } from '../http/http-call';
import { ACTION_ANSWER_BYTES, exchange, isSuccess, type HttpOutcome } from '../http/http-exchange';
import type { ActionArguments } from '../model/action-arguments';
import { CustomDeviceRefusal } from '../model/refusal';

/** A request nobody waits for still ends. */
const DISPATCH_TIMEOUT_MS = 30_000;

export interface HttpDeviceActionRun {
  definition: Pick<HttpDeviceDefinition, 'connections'>;
  action: HttpDeviceAction;
  given: ActionArguments;
  /** See `httpCall`. */
  keptSecrets: boolean;
}

function resultOfHttp(outcome: HttpOutcome): DeviceActionResult {
  if (outcome.kind === 'answer') {
    const { status, data } = outcome;
    if (isSuccess(status)) return { outcome: 'confirmed', data };
    return { outcome: 'rejected', reason: `HTTP ${status}`, data };
  }
  return { outcome: outcome.kind === 'unknown' ? 'unconfirmed' : outcome.kind, reason: outcome.reason };
}

@Injectable()
export class HttpDeviceActionsService {
  private readonly logger = new Logger(HttpDeviceActionsService.name);

  constructor(private readonly encryption: EncryptionService) {}

  async run({ definition, action, given, keptSecrets }: HttpDeviceActionRun): Promise<DeviceActionResult> {
    try {
      const decrypt = (value: string) => this.encryption.decryptIfEncrypted(value) ?? '';
      return await this.send(action, httpCall(definition, action.request, decrypt, given, keptSecrets));
    } catch (error) {
      if (error instanceof CustomDeviceRefusal) return { outcome: 'refused', reason: error.reason };
      throw error;
    }
  }

  private async send(
    { name, waitForAnswer, timeoutSeconds }: HttpDeviceAction,
    call: HttpCall,
  ): Promise<DeviceActionResult> {
    const timeoutMs = timeoutSeconds === null ? null : timeoutSeconds * 1_000;
    const options = {
      maxBytes: ACTION_ANSWER_BYTES,
      timeoutMs: waitForAnswer ? timeoutMs : (timeoutMs ?? DISPATCH_TIMEOUT_MS),
    };
    const answer = exchange(call, options).then(resultOfHttp);
    if (waitForAnswer) return answer;
    // Nobody waits for it any more. The address stays out of the log: it may hold a login.
    void answer.then(({ outcome, reason }) => {
      if (outcome !== 'confirmed') this.logger.warn(`The action "${name}" was sent and failed: ${reason}`);
    });
    return { outcome: 'sent' };
  }
}
