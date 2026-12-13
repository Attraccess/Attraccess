// The MQTT side of an observed device: its state topics, its events and the topic on which it says whether it is online.
import type { CustomDeviceDefinition, CustomDeviceStateDefinition } from '@attraccess/application-models';
import { unavailableReading, type DeviceEventOccurrence, type DeviceReading } from '@attraccess/plugins-backend-sdk';
import { eventOf } from '../mqtt/device-event';
import type { MqttTopicsService, TopicMessage } from '../mqtt/mqtt-topics.service';
import { textOf, valueAt } from '../model/value-path';
import type { DeviceSource, SourceListener, SourceUpdate, StateValue, Verdict } from './source';
import { StateValues } from './state-values';

type MqttState = CustomDeviceStateDefinition & {
  source: Extract<CustomDeviceStateDefinition['source'], { kind: 'mqtt' }>;
};
type Topic = { serverId: number; topic: string; qos: number | null; states: MqttState[] };

export interface MqttSourceListener extends SourceListener {
  event(occurrence: DeviceEventOccurrence): void;
}

/** How long a connection or the first word about being online may take before the device counts as not heard. */
export const VERDICT_WITHIN_MS = 3_000;

const isMqttState = (state: CustomDeviceStateDefinition): state is MqttState => state.source.kind === 'mqtt';

export class MqttSource implements DeviceSource {
  private readonly values: StateValues;
  private readonly topics: Topic[] = [];
  private readonly servers: ReadonlyMap<string, number>;
  /** What the device last said about itself; null: nothing since its server is connected, or it never does. */
  private online: boolean | null = null;
  /** The servers that sent anything since they are connected. */
  private readonly heard = new Set<number>();
  private readonly staleTimers = new Map<string, NodeJS.Timeout>();
  private readonly releases: (() => void)[] = [];
  /** The first connections and answers had their time. */
  private waited = false;

  constructor(
    private readonly definition: CustomDeviceDefinition,
    private readonly service: MqttTopicsService,
    private readonly listener: MqttSourceListener,
    private readonly minuteMs = 60_000,
  ) {
    this.servers = new Map(
      definition.connections.flatMap((connection) =>
        connection.kind === 'mqtt' ? [[connection.id, connection.serverId] as const] : [],
      ),
    );
    this.values = new StateValues(definition.states.filter(isMqttState));
  }

  /** Begins to listen. What is known of the topics already counts at once. */
  open(): void {
    for (const serverId of this.usedServers()) {
      this.releases.push(this.service.onConnection(serverId, (connected) => this.connection(serverId, connected)));
    }
    this.openAvailability();
    for (const state of this.values.states as MqttState[]) this.addState(state);
    for (const topic of this.topics) {
      const { serverId, qos } = topic;
      this.releases.push(
        this.service.listen(serverId, topic.topic, qos, (message) => this.stateMessage(topic, message)),
      );
      const last = this.service.last(serverId, topic.topic);
      if (last) this.take(topic, last, false);
    }
    this.openEvents();
    const timer = setTimeout(() => {
      this.waited = true;
      this.listener.changed();
    }, VERDICT_WITHIN_MS);
    timer.unref?.();
    this.releases.push(() => clearTimeout(timer));
  }

  verdicts(): Verdict[] {
    return [...this.usedServers()].map((serverId) => this.verdictOf(serverId));
  }

  readings(): StateValue[] {
    return this.values.all().map(({ state, reading }) => ({ state, reading: this.shown(state as MqttState, reading) }));
  }

  /** The events the broker keeps. */
  kept(): DeviceEventOccurrence[] {
    return this.definition.events.flatMap((event) => {
      const serverId = this.servers.get(event.connectionId);
      const messages = serverId === undefined ? [] : this.service.kept(serverId, event.topic);
      return messages.flatMap((message) => eventOf(event, message) ?? []);
    });
  }

  release(): void {
    for (const release of this.releases.splice(0)) release();
    for (const timer of this.staleTimers.values()) clearTimeout(timer);
    this.staleTimers.clear();
  }

  // --- listening ---------------------------------------------------------------------------------

  /** The servers the device uses for anything; one no state, event or action names is not part of it. */
  private usedServers(): Set<number> {
    const { availability, states, events, actions } = this.definition;
    const ids = [
      availability?.connectionId,
      ...states.map(({ source }) => source.connectionId),
      ...events.map(({ connectionId }) => connectionId),
      ...actions.map(({ request }) => request.connectionId),
    ];
    return new Set(ids.flatMap((id) => (id ? (this.servers.get(id) ?? []) : [])));
  }

  private addState(state: MqttState): void {
    const { connectionId, topic, qos } = state.source;
    const serverId = this.servers.get(connectionId);
    if (serverId === undefined) return;
    const known = this.topics.find((it) => it.serverId === serverId && it.topic === topic && it.qos === qos);
    if (known) known.states.push(state);
    else this.topics.push({ serverId, topic, qos, states: [state] });
  }

  private openAvailability(): void {
    const { availability } = this.definition;
    const serverId = availability && this.servers.get(availability.connectionId);
    if (!availability || typeof serverId !== 'number') return;
    const said = ({ content }: TopicMessage): boolean | null => {
      const found = valueAt(content, availability.path);
      const word = 'value' in found ? textOf(found.value) : null;
      return word === availability.online ? true : word === availability.offline ? false : null;
    };
    this.releases.push(
      this.service.listen(serverId, availability.topic, null, (message) => {
        this.heard.add(serverId);
        const online = said(message);
        if (online !== null) this.availability(online);
      }),
    );
    const last = this.service.last(serverId, availability.topic);
    if (last) this.online = said(last);
  }

  private openEvents(): void {
    for (const event of this.definition.events) {
      const serverId = this.servers.get(event.connectionId);
      if (serverId === undefined) continue;
      this.releases.push(
        this.service.listen(serverId, event.topic, event.qos, (message) => {
          const isNew = !this.heard.has(serverId);
          this.heard.add(serverId);
          if (isNew) this.listener.changed();
          const occurrence = message.repeated ? null : eventOf(event, message);
          if (occurrence) this.listener.event(occurrence);
        }),
      );
    }
    // Kept messages that came for another device before this one listened.
    for (const occurrence of this.kept()) this.listener.event(occurrence);
  }

  // --- what happens ------------------------------------------------------------------------------

  private connection(serverId: number, connected: boolean): void {
    const states = this.topics.filter((topic) => topic.serverId === serverId).flatMap((topic) => topic.states);
    this.heard.delete(serverId);
    // One that was connected and is not any more needs no more patience.
    if (!connected) this.waited = true;
    if (this.servers.get(this.definition.availability?.connectionId ?? '') === serverId) this.online = null;
    const lost = this.values.lose(states, connected ? 'not_reported' : 'broker_disconnected');
    for (const { key } of states) this.stopStaleTimer(key);
    this.tell({ changes: lost, live: false });
  }

  private availability(online: boolean): void {
    const before = this.online;
    if (before === online) return;
    this.online = online;
    const states = this.values.states as MqttState[];
    if (!online) this.values.lose(states, 'device_offline');
    else if (before === false) {
      // What it said before it was away no longer counts. What the broker keeps of it does, as what is known now.
      for (const topic of this.topics) {
        if (topic.states.some(({ key }) => this.values.get(key).available)) continue;
        this.values.lose(topic.states, 'not_reported');
        this.service.repeat(topic.serverId, topic.topic);
      }
    }
    this.tell({ changes: this.values.all(), live: false });
  }

  private stateMessage(topic: Topic, message: TopicMessage): void {
    const { live, found } = this.take(topic, message, true);
    this.tell({ changes: found, live: false }, { changes: live, live: true });
  }

  private take(topic: Topic, { content, retained, observedAt }: TopicMessage, arrives: boolean) {
    this.heard.add(topic.serverId);
    const details = retained
      ? { observedAt: null, freshness: 'unknown' as const }
      : { observedAt, freshness: 'fresh' as const };
    const taken = this.values.take(topic.states, content, details, arrives && !retained);
    for (const state of topic.states) this.restartStaleTimer(state);
    return taken;
  }

  private restartStaleTimer(state: MqttState): void {
    this.stopStaleTimer(state.key);
    const { staleAfterMinutes } = state.source;
    if (staleAfterMinutes === null) return;
    const timer = setTimeout(() => {
      this.staleTimers.delete(state.key);
      const lost = this.values.lose([state], 'stale', false);
      this.tell({ changes: lost, live: false });
    }, staleAfterMinutes * this.minuteMs);
    timer.unref?.();
    this.staleTimers.set(state.key, timer);
  }

  private stopStaleTimer(key: string): void {
    clearTimeout(this.staleTimers.get(key));
    this.staleTimers.delete(key);
  }

  // --- what counts -------------------------------------------------------------------------------

  private tell(...updates: SourceUpdate[]): void {
    const shown = ({ state, reading }: StateValue) => ({ state, reading: this.shown(state as MqttState, reading) });
    this.listener.changed(...updates.map(({ changes, live }) => ({ changes: changes.map(shown), live })));
  }

  /** Whether the values of a server count now; the reason when they do not. */
  private silence(serverId: number): string | null {
    if (!this.service.isConnected(serverId)) return 'broker_disconnected';
    if (!this.definition.availability || this.online === true) return null;
    return this.online === false ? 'device_offline' : 'availability_unknown';
  }

  private shown({ source }: MqttState, reading: DeviceReading): DeviceReading {
    const silence = this.silence(this.servers.get(source.connectionId) ?? -1);
    return silence === null ? reading : unavailableReading(silence, reading);
  }

  private verdictOf(serverId: number): Verdict {
    const reason = this.silence(serverId);
    if (reason === 'device_offline') return { works: false, health: 'unreachable', reason };
    if (reason !== null) {
      // Nothing heard about the device is not the same as an unreachable one.
      const health = reason === 'broker_disconnected' ? 'unreachable' : 'unknown';
      return { works: this.waited ? false : null, health, reason };
    }
    const states = this.topics.filter((topic) => topic.serverId === serverId).flatMap((topic) => topic.states);
    if (states.length > 0 && states.every(({ key }) => this.values.get(key).reason === 'stale')) {
      return { works: true, health: 'stale', reason: 'stale' };
    }
    const known = this.online === true || this.heard.has(serverId);
    return { works: true, health: known ? 'reachable' : 'unknown', reason: null };
  }
}
