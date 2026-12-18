// Tries out what an HTTP device is made of before it is saved.
import {
  HTTP_DEVICE_PROVIDER,
  type HttpDeviceAction,
  type HttpDeviceDefinition,
  type HttpDeviceRecord,
  type HttpDeviceRequest,
  type HttpDeviceState,
} from '@attraccess/application-models';
import { unavailableReading, type DeviceAction } from '@attraccess/plugins-backend-sdk';
import { Injectable } from '@nestjs/common';
import { safeAuditOrigin } from '../../../audit/policies/administration';
import { EncryptionService } from '../../../encryption/encryption.service';
import { HttpDeviceActionsService } from '../actions/http-device-actions.service';
import { CustomDeviceAuditService } from '../custom-device-audit.service';
import type { CustomDeviceConnectionTestDto, CustomDeviceStateTestDto } from '../dto/trial.dto';
import type { TestHttpDeviceConnectionDto, TestHttpDeviceStateDto } from '../dto/http-trial.dto';
import { HttpDeviceService } from '../http-device.service';
import { httpCall } from '../http/http-call';
import { ACTION_ANSWER_BYTES, exchange, fetchText } from '../http/http-exchange';
import { withArguments, type ActionArguments } from '../model/action-arguments';
import { httpDescriptionOf } from '../model/http-description';
import { httpConnectionOf } from '../model/http-address';
import { CustomDeviceRefusal } from '../model/refusal';
import { ANSWER_WITHIN_MS, CustomDeviceTrialBase, MAX_TEXT, shortened } from './custom-device-trial.base';
import { httpTrialDefinition } from './trial-definition';

const REFUSED_LOGIN = [401, 403];

// inheritance: HTTP and MQTT devices share one lifecycle (trying an action); the generic base keeps their data models apart, as the kinds differ only in their definition type.
@Injectable()
export class HttpDeviceTrialService extends CustomDeviceTrialBase<
  HttpDeviceDefinition,
  HttpDeviceRecord,
  HttpDeviceAction
> {
  constructor(
    devices: HttpDeviceService,
    private readonly actions: HttpDeviceActionsService,
    private readonly encryption: EncryptionService,
    audit: CustomDeviceAuditService,
  ) {
    super(HTTP_DEVICE_PROVIDER, devices, audit);
  }

  async connection(trial: TestHttpDeviceConnectionDto): Promise<CustomDeviceConnectionTestDto> {
    const tried = httpTrialDefinition(trial.definition, { list: 'connections', key: trial.connectionId });
    const { definition } = await this.use(trial, tried, { list: 'connections', key: trial.connectionId });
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
    const { definition } = await this.use(trial, tried, { list: 'states', key: trial.stateKey });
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
      return this.readingIn(state, answer.text, new Date().toISOString());
    } catch (error) {
      if (error instanceof CustomDeviceRefusal) return without(error.reason, null);
      throw error;
    }
  }

  protected trialOfAction(given: Record<string, unknown>, key: string) {
    return httpTrialDefinition(given, { list: 'actions', key });
  }

  protected describedAction(definition: HttpDeviceDefinition): DeviceAction {
    return httpDescriptionOf({ id: '', name: '', definition }).parts[0].actions[0];
  }

  protected runAction(
    definition: HttpDeviceDefinition,
    action: HttpDeviceAction,
    given: ActionArguments,
    keptSecrets: boolean,
  ) {
    return this.actions.run({ definition, action, given, keptSecrets });
  }

  protected targetOf(definition: HttpDeviceDefinition, { request }: HttpDeviceAction, given: ActionArguments): string {
    const connection = httpConnectionOf(definition, request.connectionId);
    return safeAuditOrigin(connection?.baseUrl ?? withArguments(request.path, given).trim());
  }

  private readonly decrypt = (value: string): string => this.encryption.decryptIfEncrypted(value) ?? '';
}
