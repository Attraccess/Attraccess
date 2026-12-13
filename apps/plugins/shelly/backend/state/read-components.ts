// What a status says about a device: which components it has, and the value of each of their states.
import { STATE_KEYS, type ComponentReading, type ShellyComponent } from './component';
import { record } from './convert';
import { readGen1 } from './gen1';
import { readGen2 } from './gen2';

/** The components that offer anything. */
export function readComponents(
  device: { generation: number; model: string | null },
  status: unknown,
): ComponentReading[] {
  const fields = record(status);
  const components = device.generation === 1 ? readGen1(fields, device.model) : readGen2(fields);
  return components.filter(
    ({ values, actions, events }) => Object.keys(values).length + actions.length + events.length > 0,
  );
}

/** The components without their values, as they are stored and described. */
export const componentsOf = (readings: readonly ComponentReading[]): ShellyComponent[] =>
  readings.map(({ kind, id, values, actions, events }) => ({
    kind,
    id,
    states: STATE_KEYS.filter((key) => values[key] !== undefined),
    actions,
    events,
  }));
