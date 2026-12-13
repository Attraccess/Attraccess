import type { CustomDeviceStateDefinition } from '@attraccess/application-models';
import { unavailableReading, type DeviceReading } from '@attraccess/plugins-backend-sdk';
import { readingOf } from '../model/state-value';
import { DeviceText } from '../model/value-path';
import type { StateValue } from './source';

/** The values of some states of one source, and which of them are only a baseline when they come back. */
export class StateValues {
  private readonly held = new Map<string, DeviceReading>();
  /** States that have no value since the source is heard (again): the next one was not seen changing. */
  private readonly baselines = new Set<string>();

  constructor(readonly states: readonly CustomDeviceStateDefinition[]) {
    for (const state of states) {
      this.held.set(state.key, unavailableReading('not_reported', null, { unit: state.unit }));
      this.baselines.add(state.key);
    }
  }

  get(key: string): DeviceReading {
    return this.held.get(key) ?? unavailableReading('not_reported');
  }

  all(): StateValue[] {
    return this.states.map((state) => ({ state, reading: this.get(state.key) }));
  }

  /** Takes a text the device sent for some states, and says which values were seen changing. */
  take(
    states: readonly CustomDeviceStateDefinition[],
    text: string | DeviceText,
    details: Parameters<typeof readingOf>[2],
    seenLive: boolean,
  ): { live: StateValue[]; found: StateValue[] } {
    const [live, found]: [StateValue[], StateValue[]] = [[], []];
    const source = typeof text === 'string' ? new DeviceText(text) : text;
    for (const state of states) {
      const reading = readingOf(state, source, details, this.get(state.key));
      this.held.set(state.key, reading);
      // A text without a value for the state leaves it waiting for its baseline.
      const isBaseline = this.baselines.has(state.key);
      if (reading.available) this.baselines.delete(state.key);
      (seenLive && !isBaseline ? live : found).push({ state, reading });
    }
    return { live, found };
  }

  /** The values only count as the last known ones. `again`: whatever comes next is a baseline. */
  lose(states: readonly CustomDeviceStateDefinition[], reason: string, again = true): StateValue[] {
    return states.map((state) => {
      const reading = unavailableReading(reason, this.get(state.key), { unit: state.unit });
      this.held.set(state.key, reading);
      if (again) this.baselines.add(state.key);
      return { state, reading };
    });
  }
}
