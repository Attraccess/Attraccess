import type { UsageMeterRate } from '@attraccess/application-models';
import type { MeterProblem, meterDefinitionFromFlow } from './metering-definition';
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

/** The one rule the start and the readiness check share: a billed meter must be defined by flows that run. */
export function meterStartRefusal(meter: PricedMeter, definition: MeterDefinition): MeterStartRefusal | null {
  if (meter.creditsPerUnit <= 0) return null;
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

export async function findMeterStartRefusals(
  store: MeteringStore,
  resourceId: number,
  getDefinition: (meterId: number) => Promise<MeterDefinition>,
): Promise<MeterStartRefusal[]> {
  const refusals: MeterStartRefusal[] = [];
  for (const meter of await listMeterRates(store, resourceId)) {
    const refusal = meterStartRefusal(meter, await getDefinition(meter.meterId));
    if (refusal) refusals.push(refusal);
  }
  return refusals;
}
