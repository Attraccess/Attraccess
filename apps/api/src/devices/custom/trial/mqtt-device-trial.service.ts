// Tries out what an MQTT device is made of before it is saved.
import {
  MQTT_DEVICE_PROVIDER,
  type MqttDeviceAction,
  type MqttDeviceDefinition,
  type MqttDeviceState,
} from '@attraccess/application-models';
import { unavailableReading } from '@attraccess/plugins-backend-sdk';
import { Injectable } from '@nestjs/common';
import type { AuditActor } from '../../../audit/recorder/audit-event';
import { MqttClientService } from '../../../mqtt/mqtt-client.service';
import { MqttDeviceActionsService } from '../actions/mqtt-device-actions.service';
import { CustomDeviceAuditService } from '../custom-device-audit.service';
import {
  DEFAULT_LISTEN_SECONDS,
  type CustomDeviceActionTestDto,
  type CustomDeviceConnectionTestDto,
  type CustomDeviceEventTestDto,
  type CustomDeviceMessageDto,
  type CustomDeviceStateTestDto,
  type TestCustomDeviceActionDto,
} from '../dto/trial.dto';
import type {
  TestMqttDeviceConnectionDto,
  TestMqttDeviceEventDto,
  TestMqttDeviceStateDto,
} from '../dto/mqtt-trial.dto';
import { withArguments } from '../model/action-arguments';
import { mqttDescriptionOf } from '../model/mqtt-description';
import { eventOf } from '../mqtt/device-event';
import { MqttTopicsService, type TopicMessage } from '../mqtt/mqtt-topics.service';
import { MqttDeviceService } from '../mqtt-device.service';
import { CustomDeviceActionTrial, readingIn, shortened } from './custom-device-action-trial';
import { mqttTrialDefinition } from './trial-definition';

const MAX_IGNORED = 10;

const messageOf = ({ topic, text, retained, observedAt }: TopicMessage): CustomDeviceMessageDto => ({
  topic,
  text: shortened(text),
  retained,
  receivedAt: observedAt,
});

@Injectable()
export class MqttDeviceTrialService {
  private readonly trials: CustomDeviceActionTrial<MqttDeviceDefinition, MqttDeviceAction>;

  constructor(
    devices: MqttDeviceService,
    private readonly actions: MqttDeviceActionsService,
    private readonly topics: MqttTopicsService,
    private readonly client: MqttClientService,
    audit: CustomDeviceAuditService,
  ) {
    this.trials = new CustomDeviceActionTrial(
      {
        key: MQTT_DEVICE_PROVIDER,
        devices,
        trialOfAction: (given, key) => mqttTrialDefinition(given, { list: 'actions', key }),
        describedAction: (definition) => mqttDescriptionOf({ id: '', name: '', definition }).parts[0].actions[0],
        runAction: (definition, action, given) => this.actions.run({ definition, action, given }),
        // Never more than the topic, and of a text argument in it only that it was given.
        targetOf: (_definition, { request }, given) => withArguments(request.topic, given),
      },
      audit,
    );
  }

  /** Does the action of the definition once, as it stands in the form. */
  action(trial: TestCustomDeviceActionDto, actor: AuditActor): Promise<CustomDeviceActionTestDto> {
    return this.trials.action(trial, actor);
  }

  async connection(trial: TestMqttDeviceConnectionDto): Promise<CustomDeviceConnectionTestDto> {
    const { definition } = await this.trials.use(trial, mqttTrialDefinition(trial.definition, null), {
      list: 'serverId',
      key: '',
    });
    try {
      await this.client.connect(definition.serverId, false);
      return { works: true, reason: null, status: null };
    } catch {
      return { works: false, reason: 'broker_disconnected', status: null };
    }
  }

  async state(trial: TestMqttDeviceStateDto): Promise<CustomDeviceStateTestDto> {
    const tried = mqttTrialDefinition(trial.definition, { list: 'states', key: trial.stateKey });
    const { definition } = await this.trials.use(trial, tried, { list: 'states', key: trial.stateKey });
    const [state] = definition.states;
    return this.read(definition, state, trial.seconds ?? DEFAULT_LISTEN_SECONDS);
  }

  async event(trial: TestMqttDeviceEventDto): Promise<CustomDeviceEventTestDto> {
    const tried = mqttTrialDefinition(trial.definition, { list: 'events', key: trial.eventKey });
    const { definition } = await this.trials.use(trial, tried, { list: 'events', key: trial.eventKey });
    const [event] = definition.events;
    const { serverId } = definition;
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

  private async read(
    { serverId }: MqttDeviceDefinition,
    state: MqttDeviceState,
    seconds: number,
  ): Promise<CustomDeviceStateTestDto> {
    const { topic, qos } = state.source;
    const message = await this.listen(serverId, topic, qos, seconds, () => true);
    if (message) return readingIn(state, message.text, message.retained ? null : message.observedAt);
    const reason = this.silence(serverId, 'not_reported');
    return { raw: null, truncated: false, reading: unavailableReading(reason, null, { unit: state.unit }) };
  }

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
}
