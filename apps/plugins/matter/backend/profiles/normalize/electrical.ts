// Electrical power (mW, mV, mA → W, V, A) and energy (mWh → kWh). 64-bit values arrive as numbers, or as decimal
// strings when they exceed 2^53.
import type { CapabilityValueState } from './types';
import { known, reported, scaledInteger, toInteger, unknown, type Normalized, type ValueNormalizer } from './values';

export const milliToUnit: ValueNormalizer = reported((raw) => scaledInteger(raw, 1000));

/** 1 kWh is 10^6 mWh. */
const KWH_DECIMALS = 6;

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

/**
 * mWh as kWh, built from its digits: the number nearest to the exact value, so it prints with at most six decimals and a
 * meter or a template never sees 5.9074670000000005. A counter beyond 2^53 mWh keeps its fraction.
 */
export const toKilowattHours = (milliwattHours: bigint): number => {
  const sign = milliwattHours < 0n ? '-' : '';
  const digits = (milliwattHours < 0n ? -milliwattHours : milliwattHours).toString().padStart(KWH_DECIMALS + 1, '0');
  return Number(`${sign}${digits.slice(0, -KWH_DECIMALS)}.${digits.slice(-KWH_DECIMALS)}`);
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
