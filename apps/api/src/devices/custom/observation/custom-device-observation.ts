// One HTTP or MQTT device as it is observed: what its sources say, told in the order the core needs it. An edit swaps
// the sources and starts over with what is known; a deletion ends it, until a device with the ID exists again.
import type { CustomDeviceRecord } from '@attraccess/application-models';
import {
  MAIN_DEVICE_PART,
  type DeviceDescription,
  type DeviceEventOccurrence,
  type DeviceFocusOptions,
  type DeviceHealth,
  type DeviceObservation,
  type DeviceObserver,
  type DeviceStateReading,
  type DeviceStateRef,
} from '@attraccess/plugins-backend-sdk';
import { Logger } from '@nestjs/common';
import { httpCall, type Decrypt } from '../http/http-call';
import type { HttpPollsService } from '../http/http-polls.service';
import { descriptionOf, UNKNOWN } from '../model/description';
import type { MqttTopicsService } from '../mqtt/mqtt-topics.service';
import { HttpSource } from './http-source';
import { MqttSource } from './mqtt-source';
import { judged, type SourceUpdate, type StateValue } from './source';

export interface ObservationContext {
  find(id: string): Promise<CustomDeviceRecord | null>;
  topics: MqttTopicsService;
  polls: HttpPollsService;
  decrypt: Decrypt;
  /** Shorter in tests. */
  minuteMs?: number;
}

const RETRY_MS = 10_000;
const logger = new Logger('CustomDeviceObservation');

type Sources = { mqtt: MqttSource; http: HttpSource };
type Focus = readonly DeviceStateRef[] | 'all';

const told = ({ state, reading }: StateValue): DeviceStateReading => ({
  part: MAIN_DEVICE_PART,
  state: state.key,
  reading,
});

export class CustomDeviceObservation implements DeviceObservation {
  health: DeviceHealth = UNKNOWN;
  private record: CustomDeviceRecord | null = null;
  private sources: Sources | null = null;
  private wanted: Focus = [];
  private wantsHealth = false;
  /** What the observer last heard: values, or that there are none now. */
  private said: 'nothing' | 'values' | 'interrupted' = 'nothing';
  /** Events from before anything was said. */
  private early: DeviceEventOccurrence[] = [];
  /** Counts the times the device was loaded; only the last one counts. */
  private turn = 0;
  private retry: NodeJS.Timeout | undefined;
  private released = false;
  /** New sources tell what they know already; it is only said together. */
  private opening = false;

  constructor(
    private readonly deviceId: string,
    private readonly observer: DeviceObserver,
    private readonly context: ObservationContext,
  ) {
    void this.load();
  }

  release(): void {
    this.released = true;
    this.turn += 1;
    clearTimeout(this.retry);
    this.close(this.sources);
    this.sources = null;
  }

  focus(states: Focus, { health = false }: DeviceFocusOptions = {}): void {
    this.wanted = states;
    this.wantsHealth = health;
    this.sources?.http.look(this.focused(), health);
  }

  kept(): readonly DeviceEventOccurrence[] {
    return this.sources?.mqtt.kept() ?? [];
  }

  /** Takes the device as it is stored now. Never throws. */
  async load(): Promise<void> {
    const turn = (this.turn += 1);
    clearTimeout(this.retry);
    try {
      const record = await this.context.find(this.deviceId);
      if (turn === this.turn) this.use(record);
    } catch (error) {
      if (turn !== this.turn) return;
      logger.warn(`The device ${this.deviceId} could not be opened: ${String(error)}`);
      if (this.said === 'nothing') this.observer.interrupted('provider_unavailable');
      this.retry = setTimeout(() => void this.load(), RETRY_MS);
      this.retry.unref?.();
    }
  }

  // --- the device --------------------------------------------------------------------------------

  private use(record: CustomDeviceRecord | null): void {
    const before = this.sources;
    const known = this.record !== null;
    this.sources = null;
    this.record = record;
    this.said = 'nothing';
    this.health = UNKNOWN;
    this.early = [];
    try {
      if (record) this.hear(record);
    } finally {
      // Only now, so shared topics and polls go on and what they know stays known.
      this.close(before);
    }
    if (!record) return this.observer.device(null);
    this.verdict();
    // Nobody waits for the answers of an edited device to learn what it has now.
    if (known && this.said === 'nothing') this.snapshot(UNKNOWN);
  }

  private hear(record: CustomDeviceRecord): void {
    const sources = this.open(record);
    this.sources = sources;
    this.opening = true;
    try {
      sources.mqtt.open();
      sources.http.look(this.focused(), this.wantsHealth);
    } finally {
      this.opening = false;
    }
  }

  private open(record: CustomDeviceRecord): Sources {
    const { definition } = record;
    const { topics, polls, decrypt, minuteMs } = this.context;
    let own: Sources | null = null;
    const isCurrent = () => own !== null && this.sources === own;
    const listener = {
      changed: (...updates: SourceUpdate[]) => {
        if (!isCurrent() || this.opening) return;
        // A snapshot has every value in it already.
        if (this.verdict() === 'snapshot' || this.said !== 'values') return;
        for (const { changes, live } of updates) {
          if (changes.length > 0) this.observer.readings(changes.map(told), { live });
        }
      },
      event: (occurrence: DeviceEventOccurrence) => {
        if (!isCurrent()) return;
        if (this.said === 'nothing') this.early.push(occurrence);
        else this.observer.event(occurrence);
      },
    };
    own = {
      mqtt: new MqttSource(definition, topics, listener, minuteMs),
      http: new HttpSource(definition, polls, (state) => httpCall(definition, state.source, decrypt), listener),
    };
    return own;
  }

  private close(sources: Sources | null): void {
    sources?.http.release();
    sources?.mqtt.release();
  }

  private focused(): Set<string> {
    if (this.wanted === 'all') return new Set(this.record?.definition.states.map(({ key }) => key));
    return new Set(this.wanted.filter(({ part }) => part === MAIN_DEVICE_PART).map(({ state }) => state));
  }

  // --- what is said ------------------------------------------------------------------------------

  /** Tells what the sources add up to now. */
  private verdict(): 'snapshot' | 'other' {
    if (!this.sources || this.released) return 'other';
    const { works, health, reason } = judged([...this.sources.mqtt.verdicts(), ...this.sources.http.verdicts()]);
    if (works === null) return 'other';
    const next = { state: health, reason, since: this.sinceOf(health, reason) };
    if (works && this.said !== 'values') {
      this.snapshot(next);
      return 'snapshot';
    }
    if (works) this.tellHealth(next);
    else this.interrupted(next);
    return 'other';
  }

  private snapshot(health: DeviceHealth): void {
    const { sources } = this;
    if (!sources) return;
    this.health = health;
    this.said = 'values';
    this.observer.snapshot(this.description(), [...sources.mqtt.readings(), ...sources.http.readings()].map(told));
    this.tellEarlyEvents();
  }

  private interrupted(health: DeviceHealth): void {
    if (this.said === 'nothing') this.observer.device(this.description());
    this.tellHealth(health);
    if (this.said === 'interrupted') return;
    this.said = 'interrupted';
    this.observer.interrupted(health.reason ?? 'device_unreachable');
    this.tellEarlyEvents();
  }

  private tellHealth(health: DeviceHealth): void {
    if (health.state === this.health.state && health.reason === this.health.reason) return;
    this.health = health;
    this.observer.health(health);
  }

  private tellEarlyEvents(): void {
    for (const occurrence of this.early.splice(0)) this.observer.event(occurrence);
  }

  private sinceOf(state: DeviceHealth['state'], reason: string | null): string | null {
    if (state === this.health.state && reason === this.health.reason) return this.health.since;
    return new Date().toISOString();
  }

  private description(): DeviceDescription {
    return descriptionOf(this.record as CustomDeviceRecord, this.health);
  }
}
