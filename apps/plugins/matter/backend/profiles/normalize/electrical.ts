// Electrical power (mW, mV, mA → W, V, A) and energy (mWh → kWh). 64-bit values arrive as numbers, or as decimal
// strings when they exceed 2^53.
import type { CapabilityValueState } from './types';
import { known, reported, scaledInteger, toInteger, unknown, type Normalized, type ValueNormalizer } from './values';

export const milliToUnit: ValueNormalizer = reported((raw) => scaledInteger(raw, 1000));

const MWH_PER_KWH = 1_000_000;

type EnergyStruct = {
  energy?: unknown;
  startTimestamp?: unknown;
  endTimestamp?: unknown;
  startSystime?: unknown;
  endSystime?: unknown;
};

const optionalNumber = (raw: unknown): number | null => {
  const integer = toInteger(raw);
  return integer === null ? null : Number(integer);
};

function periodOf(struct: EnergyStruct): CapabilityValueState['period'] {
  return {
    startTimestamp: optionalNumber(struct.startTimestamp),
    endTimestamp: optionalNumber(struct.endTimestamp),
    startSystime: optionalNumber(struct.startSystime),
    endSystime: optionalNumber(struct.endSystime),
  };
}

/** The energy of an EnergyMeasurementStruct in mWh, or null when the struct or its `energy` is malformed. */
export function energyMilliwattHours(raw: unknown): bigint | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return toInteger((raw as EnergyStruct).energy);
}

/** mWh as kWh: whole kWh and the remainder apart, so a counter beyond 2^53 mWh keeps its fraction. */
export const toKilowattHours = (milliwattHours: bigint): number => {
  const per = BigInt(MWH_PER_KWH);
  return Number(milliwattHours / per) + Number(milliwattHours % per) / MWH_PER_KWH;
};

/** The Energy Measurement struct's `energy` range: 0 to 2^62 mWh. */
export const MAX_ENERGY_MWH = 2n ** 62n;

/** An EnergyMeasurementStruct as kWh with its period. Energy is never negative in the specification. */
export const energyValue: ValueNormalizer = reported((raw): Normalized => {
  const energy = energyMilliwattHours(raw);
  if (energy === null) return unknown('malformed');
  const period = periodOf(raw as EnergyStruct);
  if (energy < 0n || energy > MAX_ENERGY_MWH) return { ...unknown('out_of_range'), period };
  return { ...known(toKilowattHours(energy)), period };
});
