// Tries out what an HTTP device is made of before it is saved.
import {
  HTTP_DEVICE_PROVIDER,
  type HttpDeviceAction,
  type HttpDeviceDefinition,
  type HttpDeviceRequest,
  type HttpDeviceState,
} from '@attraccess/application-models';
import { unavailableReading } from '@attraccess/plugins-backend-sdk';
import { Injectable } from '@nestjs/common';
import type { AuditActor } from '../../../audit/recorder/audit-event';
import { safeAuditOrigin } from '../../../audit/policies/administration';
import { EncryptionService } from '../../../encryption/encryption.service';
import { HttpDeviceActionsService } from '../actions/http-device-actions.service';
import { CustomDeviceAuditService } from '../custom-device-audit.service';
import type {
  CustomDeviceActionTestDto,
  CustomDeviceConnectionTestDto,
  CustomDeviceStateTestDto,
  TestCustomDeviceActionDto,
} from '../dto/trial.dto';
import type { TestHttpDeviceConnectionDto, TestHttpDeviceStateDto } from '../dto/http-trial.dto';
import { HttpDeviceService } from '../http-device.service';
import { httpCall } from '../http/http-call';
import { ACTION_ANSWER_BYTES, exchange, fetchText } from '../http/http-exchange';
import { withArguments, type ActionArguments } from '../model/action-arguments';
import { httpDescriptionOf } from '../model/http-description';
import { httpConnectionOf } from '../model/http-address';
import { CustomDeviceRefusal } from '../model/refusal';
import {
  ANSWER_WITHIN_MS,
  CustomDeviceActionTrial,
  MAX_TEXT,
  readingIn,
  shortened,
} from './custom-device-action-trial';
import { httpTrialDefinition } from './trial-definition';

const REFUSED_LOGIN = [401, 403];

/** Where an action goes, for the audit log: never more than the server. */
const httpTargetOf = (definition: HttpDeviceDefinition, { request }: HttpDeviceAction, given: ActionArguments) => {
  const connection = httpConnectionOf(definition, request.connectionId);
  return safeAuditOrigin(connection?.baseUrl ?? withArguments(request.path, given).trim());
};

@Injectable()
export class HttpDeviceTrialService {
  private readonly trials: CustomDeviceActionTrial<HttpDeviceDefinition, HttpDeviceAction>;

  constructor(
    devices: HttpDeviceService,
    private readonly actions: HttpDeviceActionsService,
    private readonly encryption: EncryptionService,
    audit: CustomDeviceAuditService,
  ) {
    this.trials = new CustomDeviceActionTrial(
      {
        key: HTTP_DEVICE_PROVIDER,
        devices,
        trialOfAction: (given, key) => httpTrialDefinition(given, { list: 'actions', key }),
        describedAction: (definition) => httpDescriptionOf({ id: '', name: '', definition }).parts[0].actions[0],
        runAction: (definition, action, given, keptSecrets) =>
          this.actions.run({ definition, action, given, keptSecrets }),
        targetOf: httpTargetOf,
      },
      audit,
    );
  }

  /** Does the action of the definition once, as it stands in the form. */
  action(trial: TestCustomDeviceActionDto, actor: AuditActor): Promise<CustomDeviceActionTestDto> {
    return this.trials.action(trial, actor);
  }

  async connection(trial: TestHttpDeviceConnectionDto): Promise<CustomDeviceConnectionTestDto> {
    const tried = httpTrialDefinition(trial.definition, { list: 'connections', key: trial.connectionId });
    const { definition } = await this.trials.use(trial, tried, { list: 'connections', key: trial.connectionId });
    const [connection] = definition.connections;
    const failed = (reason: string, status: number | null = null) => ({ works: false, reason, status });
    const request: HttpDeviceRequest = {
      connectionId: connection.id,
      method: 'GET',
      path: '',
      headers: [],
      body: '',
    };
    try {
      const call = httpCall(definition, request, this.decrypt);
      const answer = await exchange(call, { maxBytes: ACTION_ANSWER_BYTES, text: true, timeoutMs: ANSWER_WITHIN_MS });
      if (answer.kind !== 'answer') return failed(answer.reason);
      const { status } = answer;
      // Many devices have nothing at their base address; that they answer is what counts.
      return REFUSED_LOGIN.includes(status) ? failed(`HTTP ${status}`, status) : { works: true, reason: null, status };
    } catch (error) {
      if (error instanceof CustomDeviceRefusal) return failed(error.reason);
      throw error;
    }
  }

  async state(trial: TestHttpDeviceStateDto): Promise<CustomDeviceStateTestDto> {
    const tried = httpTrialDefinition(trial.definition, { list: 'states', key: trial.stateKey });
    const { definition } = await this.trials.use(trial, tried, { list: 'states', key: trial.stateKey });
    const [state] = definition.states;
    return this.read(definition, state);
  }

  private async read(definition: HttpDeviceDefinition, state: HttpDeviceState): Promise<CustomDeviceStateTestDto> {
    const without = (reason: string, raw: string | null) => ({
      raw: raw === null ? null : shortened(raw),
      truncated: (raw ?? '').length > MAX_TEXT,
      reading: unavailableReading(reason, null, { unit: state.unit }),
    });
    try {
      const answer = await fetchText(httpCall(definition, state.source, this.decrypt), ANSWER_WITHIN_MS);
      if ('reason' in answer) return without(answer.reason, answer.text);
      return readingIn(state, answer.text, new Date().toISOString());
    } catch (error) {
      if (error instanceof CustomDeviceRefusal) return without(error.reason, null);
      throw error;
    }
  }

  private readonly decrypt = (value: string): string => this.encryption.decryptIfEncrypted(value) ?? '';
}
