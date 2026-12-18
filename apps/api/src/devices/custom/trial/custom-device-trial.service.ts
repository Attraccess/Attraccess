// The test tools: they use a definition as it stands in the form, with the secrets of the saved device where the form
// has none. Nothing is stored.
import type {
  CustomDeviceActionDefinition,
  CustomDeviceDefinition,
  CustomDeviceHttpRequest,
  CustomDeviceKind,
  CustomDeviceStateDefinition,
} from '@attraccess/application-models';
import { unavailableReading, type DeviceAction, type DeviceValue } from '@attraccess/plugins-backend-sdk';
import { Injectable } from '@nestjs/common';
import { cutText } from '../cut-text';
import { safeAuditOrigin } from '../../../audit/policies/administration';
import type { AuditActor } from '../../../audit/recorder/audit-event';
import { EncryptionService } from '../../../encryption/encryption.service';
import { MqttClientService } from '../../../mqtt/mqtt-client.service';
import { actionNeedsConfirmation } from '../../errors';
import { argumentValues, InvalidArgumentError } from '../../model/arguments';
import { CustomDeviceActionsService } from '../actions/custom-device-actions.service';
import { CustomDeviceAuditService } from '../custom-device-audit.service';
import { CustomDeviceService, invalidDefinition, type SealedDefinition } from '../custom-device.service';
import {
  DEFAULT_LISTEN_SECONDS,
  type CustomDeviceActionTestDto,
  type CustomDeviceConnectionTestDto,
  type CustomDeviceEventTestDto,
  type CustomDeviceMessageDto,
  type CustomDeviceStateTestDto,
  type TestCustomDeviceActionDto,
  type TestCustomDeviceConnectionDto,
  type TestCustomDeviceEventDto,
  type TestCustomDeviceStateDto,
} from '../dto/trial.dto';
import { httpCall } from '../http/http-call';
import { ACTION_ANSWER_BYTES, exchange, fetchText } from '../http/http-exchange';
import { withArguments, type ActionArguments } from '../model/action-arguments';
import { descriptionOf } from '../model/description';
import { httpConnectionOf } from '../model/http-address';
import { CustomDeviceRefusal } from '../model/refusal';
import { readingOf } from '../model/state-value';
import { eventOf } from '../mqtt/device-event';
import { MqttTopicsService, type TopicMessage } from '../mqtt/mqtt-topics.service';
import { trialDefinition, type Tried } from './trial-definition';

const ANSWER_WITHIN_MS = 10_000;
/** An action without a limit must not keep the request of a browser open for ever. */
const ACTION_LIMIT_SECONDS = 120;
const MAX_TEXT = 20_000;
const MAX_IGNORED = 10;
const REFUSED_LOGIN = [401, 403];

type HttpState = Extract<CustomDeviceStateDefinition['source'], { kind: 'http' }>;
type MqttState = Extract<CustomDeviceStateDefinition['source'], { kind: 'mqtt' }>;

const shortened = (text: string): string => (text.length > MAX_TEXT ? cutText(text, MAX_TEXT) : text);

const messageOf = ({ topic, text, retained, observedAt }: TopicMessage): CustomDeviceMessageDto => ({
  topic,
  text: shortened(text),
  retained,
  receivedAt: observedAt,
});

const serverOf = ({ connections }: CustomDeviceDefinition): number => {
  const [connection] = connections;
  return connection?.kind === 'mqtt' ? connection.serverId : -1;
};

/** Where an action goes, for the audit log: never more than the server or the topic. */
function targetOf(
  definition: CustomDeviceDefinition,
  { request }: CustomDeviceActionDefinition,
  given: ActionArguments,
) {
  if (request.kind === 'mqtt') return withArguments(request.topic, given);
  const connection = httpConnectionOf(definition, request.connectionId);
  return safeAuditOrigin(connection?.baseUrl ?? withArguments(request.path, given).trim());
}

@Injectable()
export class CustomDeviceTrialService {
  constructor(
    private readonly devices: CustomDeviceService,
    private readonly actions: CustomDeviceActionsService,
    private readonly topics: MqttTopicsService,
    private readonly client: MqttClientService,
    private readonly encryption: EncryptionService,
    private readonly audit: CustomDeviceAuditService,
  ) {}

  async connection(
    kind: CustomDeviceKind,
    trial: TestCustomDeviceConnectionDto,
  ): Promise<CustomDeviceConnectionTestDto> {
    const { definition } = await this.use(kind, trial, { list: 'connections', key: trial.connectionId });
    const [connection] = definition.connections;
    const failed = (reason: string, status: number | null = null) => ({ works: false, reason, status });
    if (connection.kind === 'mqtt') {
      try {
        await this.client.connect(connection.serverId, false);
        return { works: true, reason: null, status: null };
      } catch {
        return failed('broker_disconnected');
      }
    }
    const request: CustomDeviceHttpRequest = {
      kind: 'http',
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

  async state(kind: CustomDeviceKind, trial: TestCustomDeviceStateDto): Promise<CustomDeviceStateTestDto> {
    const { definition } = await this.use(kind, trial, { list: 'states', key: trial.stateKey });
    const [state] = definition.states;
    const { source } = state;
    if (source.kind === 'http') return this.httpState(definition, state, source);
    return this.mqttState(definition, state, source, trial.seconds ?? DEFAULT_LISTEN_SECONDS);
  }

  async action(
    kind: CustomDeviceKind,
    trial: TestCustomDeviceActionDto,
    actor: AuditActor,
  ): Promise<CustomDeviceActionTestDto> {
    const { definition, kept } = await this.use(kind, trial, { list: 'actions', key: trial.actionKey });
    const [action] = definition.actions;
    const [described] = descriptionOf({ id: '', name: '', definition }).parts[0].actions;
    // The same guard as on the device page: a lock is not operated without a confirmation.
    if (described.guard && trial.confirmed !== true) throw actionNeedsConfirmation(described.guard);
    const saved = trial.deviceId === undefined ? null : await this.devices.record(trial.deviceId);
    const given = this.argumentsOf(described, trial.arguments ?? {});
    const limited = { ...action, timeoutSeconds: action.timeoutSeconds ?? ACTION_LIMIT_SECONDS };
    const { outcome, reason, data } = await this.actions.run({
      definition,
      action: limited,
      given,
      keptSecrets: kept.size > 0,
    });
    await this.audit.actionTested(
      {
        kind,
        deviceId: saved?.id ?? null,
        deviceName: trial.deviceName?.trim() || saved?.name || '',
        actionName: action.name,
        target: targetOf(definition, action, given),
        outcome,
      },
      actor,
    );
    const text = typeof data === 'string' ? data : (JSON.stringify(data) ?? '');
    const truncated = text.length > MAX_TEXT;
    return { outcome, reason: reason ?? null, data: truncated ? shortened(text) : (data ?? null), truncated };
  }

  async event(kind: CustomDeviceKind, trial: TestCustomDeviceEventDto): Promise<CustomDeviceEventTestDto> {
    const { definition } = await this.use(kind, trial, { list: 'events', key: trial.eventKey });
    const [event] = definition.events;
    const serverId = serverOf(definition);
    const ignored: CustomDeviceMessageDto[] = [];
    const found = await this.listen(
      serverId,
      event.topic,
      event.qos,
      trial.seconds ?? DEFAULT_LISTEN_SECONDS,
      (message) => {
        if (eventOf(event, message)) return true;
        ignored.push(messageOf(message));
        if (ignored.length > MAX_IGNORED) ignored.shift();
        return false;
      },
    );
    return { event: found && messageOf(found), reason: found ? null : this.silence(serverId, 'no_reply'), ignored };
  }

  // --- one state ---------------------------------------------------------------------------------

  private async httpState(
    definition: CustomDeviceDefinition,
    state: CustomDeviceStateDefinition,
    source: HttpState,
  ): Promise<CustomDeviceStateTestDto> {
    const without = (reason: string, raw: string | null) => ({
      raw: raw === null ? null : shortened(raw),
      truncated: (raw ?? '').length > MAX_TEXT,
      reading: unavailableReading(reason, null, { unit: state.unit }),
    });
    try {
      const answer = await fetchText(httpCall(definition, source, this.decrypt), ANSWER_WITHIN_MS);
      if ('reason' in answer) return without(answer.reason, answer.text);
      return this.readingIn(state, answer.text, new Date().toISOString());
    } catch (error) {
      if (error instanceof CustomDeviceRefusal) return without(error.reason, null);
      throw error;
    }
  }

  private async mqttState(
    definition: CustomDeviceDefinition,
    state: CustomDeviceStateDefinition,
    { topic, qos }: MqttState,
    seconds: number,
  ): Promise<CustomDeviceStateTestDto> {
    const serverId = serverOf(definition);
    const message = await this.listen(serverId, topic, qos, seconds, () => true);
    if (message) return this.readingIn(state, message.text, message.retained ? null : message.observedAt);
    const reason = this.silence(serverId, 'not_reported');
    return { raw: null, truncated: false, reading: unavailableReading(reason, null, { unit: state.unit }) };
  }

  private readingIn(state: CustomDeviceStateDefinition, text: string, observedAt: string | null) {
    const freshness = observedAt === null ? 'unknown' : 'fresh';
    const reading = readingOf(state, text, { observedAt, freshness });
    return { raw: shortened(text), truncated: text.length > MAX_TEXT, reading };
  }

  // --- shared ------------------------------------------------------------------------------------

  /** The first message that counts, among those known already and those that come in time. */
  private async listen(
    serverId: number,
    filter: string,
    qos: number | null,
    seconds: number,
    counts: (message: TopicMessage) => boolean,
  ): Promise<TopicMessage | null> {
    const disconnect = this.topics.onConnection(serverId, () => undefined);
    let stop: () => void = () => undefined;
    let timer: NodeJS.Timeout | undefined;
    try {
      return await new Promise<TopicMessage | null>((resolve) => {
        timer = setTimeout(() => resolve(null), seconds * 1_000);
        stop = this.topics.listen(serverId, filter, qos, (message) => void (counts(message) && resolve(message)));
        const known = this.topics.kept(serverId, filter).find(counts) ?? this.topics.last(serverId, filter);
        if (known && counts(known)) resolve(known);
      });
    } finally {
      clearTimeout(timer);
      stop();
      disconnect();
    }
  }

  /** Why nothing came. */
  private silence(serverId: number, otherwise: string): string {
    return this.topics.isConnected(serverId) ? otherwise : 'broker_disconnected';
  }

  /** The definition with only what is tried, ready to be used. Throws the answer to the request otherwise. */
  private async use(
    kind: CustomDeviceKind,
    { definition: given, deviceId }: { definition: Record<string, unknown>; deviceId?: string },
    tried: Tried,
  ): Promise<SealedDefinition> {
    const trial = trialDefinition(given, tried);
    if (!trial) throw invalidDefinition([{ path: [tried.list], message: `There is no "${tried.key}".` }]);
    const before = deviceId === undefined ? null : await this.devices.record(deviceId);
    const sealed = await this.devices.sealed(kind, trial.definition, before, trial.placeOf);
    if (sealed.issues.length > 0) throw invalidDefinition(sealed.issues);
    return sealed;
  }

  private argumentsOf(action: DeviceAction, given: Record<string, unknown>): Record<string, DeviceValue> {
    try {
      return argumentValues(action, given);
    } catch (error) {
      if (!(error instanceof InvalidArgumentError)) throw error;
      throw invalidDefinition([
        { path: ['arguments', error.argument], message: error.message, messageDe: error.text.de },
      ]);
    }
  }

  private readonly decrypt = (value: string): string => this.encryption.decryptIfEncrypted(value) ?? '';
}
