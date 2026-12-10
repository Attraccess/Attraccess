import type { UsageMeterRate } from '@attraccess/application-models';
import { type MeterProblem, meterDefinitionFromFlow } from './metering-definition';
import type { MeteringStore } from './metering-store.port';

/** A meter whose setup alone makes every session start fail. */
export interface MeterStartRefusal {
  code: 'METER_NOT_CONFIGURED';
  meterId: number;
  meterName: string;
  problems: MeterProblem[];
}

type MeterDefinition = ReturnType<typeof meterDefinitionFromFlow>;
type PricedMeter = Pick<UsageMeterRate, 'meterId' | 'name' | 'creditsPerUnit'>;

/** Only a billed meter can refuse a start; a meter without a rate just tracks, whatever its flows do. */
function isBilled(meter: PricedMeter): boolean {
  return meter.creditsPerUnit > 0;
}

/** The one rule the start and the readiness check share: a billed meter must be defined by flows that run. */
export function meterStartRefusal(meter: PricedMeter, definition: MeterDefinition): MeterStartRefusal | null {
  if (!isBilled(meter)) return null;
  if (definition.configured && !definition.startSwitchedOff) return null;
  return {
    code: 'METER_NOT_CONFIGURED',
    meterId: meter.meterId,
    meterName: meter.name,
    problems: definition.startSwitchedOff ? ['start-switched-off'] : definition.problems,
  };
}

/** The active meters of a resource, in the terms a starting session captures them. */
export async function listMeterRates(store: MeteringStore, resourceId: number): Promise<UsageMeterRate[]> {
  return (await store.listMeters(resourceId)).map((meter) => ({
    meterId: meter.id,
    name: meter.name,
    creditsPerUnit: meter.creditsPerUnit,
    allocation: meter.allocation,
  }));
}

/**
 * Why a start would be refused for the meter setup alone. The readiness poll runs this often, so the resource's flow
 * is loaded once, and only when a billed meter needs its definition. Each definition comes from
 * {@link meterDefinitionFromFlow}, as the start's (`MeteringCatalog.getDefinition`) does.
 */
export async function findMeterStartRefusals(store: MeteringStore, resourceId: number): Promise<MeterStartRefusal[]> {
  const billed = (await listMeterRates(store, resourceId)).filter(isBilled);
  if (billed.length === 0) return [];
  const flow = await store.findDefinitionFlow(resourceId);
  return billed.flatMap((meter) => meterStartRefusal(meter, meterDefinitionFromFlow(meter.meterId, flow)) ?? []);
}
