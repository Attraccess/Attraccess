// The parts of a Shelly and what each can be read for (ATT-1566): whether an output is on, its power in W and its energy
// counter in kWh, from a status read (Gen1 `/status`, Gen2+ `Shelly.GetStatus`). A value the device does not give is never
// turned into 0 or off: it has a reason instead.
import type { Localized } from '../flow/kinds';

export type ValueKey = 'output' | 'power' | 'energy';
export type Value = number | boolean;

export interface ComponentRef {
  kind: string;
  id: number;
}

/** Why a status that was read holds no usable value. */
export type MissingReason = 'not_reported' | 'null_from_device' | 'malformed' | 'out_of_range' | 'invalid_reading';

export type ReadValue = { value: Value; reason: null } | { value: null; reason: MissingReason };

export interface ValueDefinition {
  key: ValueKey;
  type: 'boolean' | 'number';
  unit: 'W' | 'kWh' | null;
  label: Localized;
}

export const VALUES: readonly ValueDefinition[] = [
  { key: 'output', type: 'boolean', unit: null, label: { en: 'Output', de: 'Ausgang' } },
  { key: 'power', type: 'number', unit: 'W', label: { en: 'Power', de: 'Leistung' } },
  { key: 'energy', type: 'number', unit: 'kWh', label: { en: 'Energy counter', de: 'Energiezähler' } },
];

export const valueDefinition = (key: unknown): ValueDefinition | null =>
  VALUES.find((candidate) => candidate.key === key) ?? null;

type Fields = Record<string, unknown>;
type Converter = (raw: unknown) => ReadValue;

const isRecord = (value: unknown): value is Fields =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const record = (value: unknown): Fields => (isRecord(value) ? value : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const missing = (reason: MissingReason): ReadValue => ({ value: null, reason });
const known = (value: Value): ReadValue => ({ value, reason: null });

const onOff: Converter = (raw) => (typeof raw === 'boolean' ? known(raw) : missing('malformed'));

/** Meters take nine decimals; six (1 mWh) already keep every digit a Shelly counts, and never print as `1e-7`. */
const DECIMALS = 6;
const rounded = (value: number) => Number(value.toFixed(DECIMALS)) + 0;

const watts: Converter = (raw) =>
  typeof raw === 'number' && Number.isFinite(raw) ? known(rounded(raw)) : missing('malformed');

const kilowattHours =
  (perKilowattHour: number): Converter =>
  (raw) => {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return missing('malformed');
    return raw < 0 ? missing('out_of_range') : known(rounded(raw / perKilowattHour));
  };
const fromWattHours = kilowattHours(1000);
/** Gen1 `meters` count Watt-minutes; Gen1 `emeters` and Gen2+ count Wh. */
const fromWattMinutes = kilowattHours(60_000);

/** One value of a part: where it stands in the status and how it converts. */
interface Source {
  key: ValueKey;
  raw: unknown;
  convert: Converter;
  /** Gen1 meters say themselves when their reading is not valid. */
  valid: boolean;
}

/** A field the device reports, null included; nothing for one it does not have. */
function source(key: ValueKey, from: Fields, field: string, convert: Converter): Source[] {
  return Object.hasOwn(from, field) ? [{ key, raw: from[field], convert, valid: from.is_valid !== false }] : [];
}

interface PartKind {
  kind: string;
  label: Localized;
  partLabel(id: number): Localized;
  /** The ids of the parts of this kind in a status. */
  ids(status: Fields): number[];
  sources(status: Fields, id: number): Source[];
}

const numbered =
  (en: string, de: string) =>
  (id: number): Localized => ({ en: `${en} ${id}`, de: `${de} ${id}` });

// --- Gen2 and later: components `<kind>:<id>` ------------------------------------------------------

function componentIds(status: Fields, prefix: string): number[] {
  return Object.keys(status)
    .flatMap((key) => {
      const [kind, id, rest] = key.split(':');
      return kind === prefix && rest === undefined && /^\d+$/.test(id ?? '') && isRecord(status[key])
        ? [Number(id)]
        : [];
    })
    .sort((a, b) => a - b);
}

const component = (status: Fields, kind: string, id: number) => record(status[`${kind}:${id}`]);

function gen2Kind(kind: string, label: Localized, name: Localized): PartKind {
  return {
    kind,
    label,
    partLabel: numbered(name.en, name.de),
    ids: (status) => componentIds(status, kind),
    sources(status, id) {
      const part = component(status, kind, id);
      const counter = part.aenergy === null ? { total: null } : record(part.aenergy);
      return [
        // A cover has no single output that is on or off.
        ...(kind === 'cover' ? [] : source('output', part, 'output', onOff)),
        ...source('power', part, 'apower', watts),
        ...source('energy', counter, 'total', fromWattHours),
      ];
    },
  };
}

const EM1: PartKind = {
  kind: 'em1',
  label: { en: 'Energy meter', de: 'Energiezähler' },
  partLabel: numbered('Energy meter', 'Energiezähler'),
  ids: (status) => componentIds(status, 'em1'),
  // The counter is a component of its own.
  sources: (status, id) => [
    ...source('power', component(status, 'em1', id), 'act_power', watts),
    ...source('energy', component(status, 'em1data', id), 'total_act_energy', fromWattHours),
  ],
};

function threePhase(kind: string, suffix: Localized, power: string, energy: string): PartKind {
  const name = numbered('Three-phase meter', 'Dreiphasenzähler');
  return {
    kind,
    label: { en: `Three-phase meter${suffix.en}`, de: `Dreiphasenzähler${suffix.de}` },
    partLabel: (id) => ({ en: `${name(id).en}${suffix.en}`, de: `${name(id).de}${suffix.de}` }),
    ids: (status) => componentIds(status, 'em'),
    sources: (status, id) => [
      ...source('power', component(status, 'em', id), power, watts),
      ...source('energy', component(status, 'emdata', id), energy, fromWattHours),
    ],
  };
}

const phase = (letter: string) =>
  threePhase(
    `em-${letter}`,
    { en: `, phase ${letter.toUpperCase()}`, de: `, Phase ${letter.toUpperCase()}` },
    `${letter}_act_power`,
    `${letter}_total_act_energy`,
  );

const GEN2_KINDS: readonly PartKind[] = [
  gen2Kind('switch', { en: 'Switch output', de: 'Schaltausgang' }, { en: 'Switch', de: 'Schalter' }),
  gen2Kind('light', { en: 'Light', de: 'Licht' }, { en: 'Light', de: 'Licht' }),
  gen2Kind('rgb', { en: 'RGB light', de: 'RGB-Licht' }, { en: 'RGB light', de: 'RGB-Licht' }),
  gen2Kind('rgbw', { en: 'RGBW light', de: 'RGBW-Licht' }, { en: 'RGBW light', de: 'RGBW-Licht' }),
  gen2Kind('cct', { en: 'CCT light', de: 'CCT-Licht' }, { en: 'CCT light', de: 'CCT-Licht' }),
  gen2Kind('rgbcct', { en: 'RGBCCT light', de: 'RGBCCT-Licht' }, { en: 'RGBCCT light', de: 'RGBCCT-Licht' }),
  gen2Kind('cover', { en: 'Cover', de: 'Rollladen' }, { en: 'Cover', de: 'Rollladen' }),
  gen2Kind('pm1', { en: 'Power meter', de: 'Leistungsmesser' }, { en: 'Power meter', de: 'Leistungsmesser' }),
  EM1,
  threePhase('em', { en: ', total', de: ', gesamt' }, 'total_act_power', 'total_act'),
  phase('a'),
  phase('b'),
  phase('c'),
];

// --- Gen1: lists in `/status` ----------------------------------------------------------------------

const indexes = (value: unknown) => list(value).flatMap((entry, index) => (isRecord(entry) ? [index] : []));

const meterSources = (meter: Fields, convert: Converter): Source[] => [
  ...source('power', meter, 'power', watts),
  ...source('energy', meter, 'total', convert),
];

/** The outputs the `meters` belong to: one kind of output with a meter each. A shared meter belongs to none. */
function meteredOutputs(status: Fields): { field: 'relays' | 'lights'; count: number } | null {
  const [relays, lights] = [list(status.relays).length, list(status.lights).length];
  if (relays > 0 && lights > 0) return null;
  const owner =
    relays > 0 ? ({ field: 'relays', count: relays } as const) : ({ field: 'lights', count: lights } as const);
  return owner.count > 0 && list(status.meters).length >= owner.count ? owner : null;
}

function gen1Output(kind: string, field: 'relays' | 'lights', label: Localized, name: Localized): PartKind {
  return {
    kind,
    label,
    partLabel: numbered(name.en, name.de),
    ids: (status) => indexes(status[field]),
    sources: (status, id) => [
      ...source('output', record(list(status[field])[id]), 'ison', onOff).map((entry) => ({ ...entry, valid: true })),
      ...(meteredOutputs(status)?.field === field
        ? meterSources(record(list(status.meters)[id]), fromWattMinutes)
        : []),
    ],
  };
}

const GEN1_KINDS: readonly PartKind[] = [
  gen1Output('switch', 'relays', { en: 'Switch output', de: 'Schaltausgang' }, { en: 'Switch', de: 'Schalter' }),
  gen1Output('light', 'lights', { en: 'Light', de: 'Licht' }, { en: 'Light', de: 'Licht' }),
  {
    kind: 'meter',
    label: { en: 'Power meter', de: 'Leistungsmesser' },
    partLabel: numbered('Power meter', 'Leistungsmesser'),
    ids: (status) => indexes(status.meters).filter((index) => index >= (meteredOutputs(status)?.count ?? 0)),
    sources: (status, id) => meterSources(record(list(status.meters)[id]), fromWattMinutes),
  },
  {
    kind: 'emeter',
    label: { en: 'Energy meter', de: 'Energiezähler' },
    partLabel: numbered('Energy meter', 'Energiezähler'),
    ids: (status) => indexes(status.emeters),
    sources: (status, id) => meterSources(record(list(status.emeters)[id]), fromWattHours),
  },
];

const kindsOf = (generation: number) => (generation === 1 ? GEN1_KINDS : GEN2_KINDS);

// --- what the nodes ask ----------------------------------------------------------------------------

export interface Part {
  component: ComponentRef;
  values: ValueKey[];
}

/** The parts a status offers, each with at least one value. */
export function partsOf(generation: number, status: unknown): Part[] {
  const fields = record(status);
  return kindsOf(generation).flatMap((kind) =>
    kind.ids(fields).flatMap((id) => {
      const values = kind.sources(fields, id).map(({ key }) => key);
      return values.length > 0 ? [{ component: { kind: kind.kind, id }, values }] : [];
    }),
  );
}

/** One value of one part, converted to its unit, or why there is none. */
export function readValue(generation: number, status: unknown, { kind, id }: ComponentRef, key: ValueKey): ReadValue {
  const fields = record(status);
  const part = kindsOf(generation).find((candidate) => candidate.kind === kind);
  const found = part?.ids(fields).includes(id)
    ? part.sources(fields, id).find((entry) => entry.key === key)
    : undefined;
  if (!found || found.raw === undefined) return missing('not_reported');
  if (!found.valid) return missing('invalid_reading');
  return found.raw === null ? missing('null_from_device') : found.convert(found.raw);
}

const anyKind = (kind: string) => [...GEN2_KINDS, ...GEN1_KINDS].find((candidate) => candidate.kind === kind);

export const isPartKind = (kind: unknown): kind is string => typeof kind === 'string' && anyKind(kind) !== undefined;

/** Names need no device: a kind that both generations have is called the same. */
export const kindLabel = (kind: string): Localized => anyKind(kind)?.label ?? { en: kind, de: kind };
export const partLabel = ({ kind, id }: ComponentRef): Localized =>
  anyKind(kind)?.partLabel(id) ?? { en: `${kind} ${id}`, de: `${kind} ${id}` };
