// The page keeps its own copies of a few backend and contract constants, so the bundle does not pull in the backend or
// zod. These checks fail when a copy drifts from its source, or when the shared profile catalogue names a text the
// page does not have (it would otherwise show a raw key).
import {
  carrierReasonSchema,
  FEATURE_FAMILIES as CONTRACT_FAMILIES,
  MATTER_BLE,
  MAX_NODE_LABEL_BYTES,
  MAX_WIFI_SSID_BYTES as CONTRACT_MAX_SSID_BYTES,
  SERVICE_TOKEN_PATTERN,
  utf8Length,
  wifiCredentialsSchema,
} from '@attraccess/matter-contract';
import { describe, expect, it } from 'vitest';
import { MATTER_COPY } from './i18n';
import { LEGACY_PRIMARY_PROFILES, PRIMARY_PROFILES, PROFILE_CATALOGUE } from '../../shared/profiles';
import { FEATURE_FAMILIES } from './capabilities';
import { CARRIER_REASONS } from './commissioning/bluetooth/bluetoothApi';
import {
  MATTER_C1,
  MATTER_C2,
  MATTER_C3,
  MATTER_SERVICE,
  MATTER_SERVICE_UUID,
} from './commissioning/bluetooth/matterServiceData';
import {
  MAX_WIFI_SSID_BYTES,
  utf8Length as wifiUtf8Length,
  wifiPassphraseValid,
  wifiSsidValid,
} from './commissioning/bluetooth/WifiFields';
import { labelBytes, MAX_LABEL_BYTES } from './devices/labelLimits';
import { SERVICE_TOKEN } from './settingsValidation';

/** The text at a dotted key, or undefined. */
const textAt = (copy: Record<string, unknown>, key: string): unknown =>
  key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node !== null && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
      copy,
    );

/** Every translation key the catalogue references: labels, descriptions, variants, values, commands and arguments. */
const catalogueKeys = PROFILE_CATALOGUE.flatMap((profile) => [
  profile.labelKey,
  profile.descriptionKey,
  ...profile.variants.map((variant) => variant.labelKey),
  ...profile.values.map((value) => value.labelKey),
  ...(profile.controlGroups ?? []).map((group) => group.labelKey),
  ...Object.values(profile.outcomeLabels ?? {}),
  ...profile.commands.flatMap((command) => [
    command.labelKey,
    ...(command.unsupportedLabelKey ? [command.unsupportedLabelKey] : []),
    ...command.args.flatMap((arg) => [arg.labelKey, ...(arg.options ?? []).map((option) => option.labelKey)]),
  ]),
]);

/** Every enum value a shown value can take: under the profile's own `enum`, else the shared `profiles.enum`. */
const enumKeys = PROFILE_CATALOGUE.flatMap((profile) =>
  profile.values
    .filter((value) => value.role !== 'constraint')
    .flatMap((value) => (value.constraints?.enum ?? []).filter((entry): entry is string => Boolean(entry)))
    .map((entry) => [`profiles.${profile.key}.enum.${entry}`, `profiles.enum.${entry}`] as const),
);

const { en, de } = MATTER_COPY;

describe('frontend copies of backend and contract constants', () => {
  it('has the contract feature families', () => expect(FEATURE_FAMILIES).toEqual(CONTRACT_FAMILIES));

  it('validates the token like the contract', () => {
    expect(SERVICE_TOKEN.source).toBe(SERVICE_TOKEN_PATTERN.source);
    expect(SERVICE_TOKEN.flags).toBe(SERVICE_TOKEN_PATTERN.flags);
  });

  it('limits names like the contract, in bytes', () => {
    expect(MAX_LABEL_BYTES).toBe(MAX_NODE_LABEL_BYTES);
    for (const sample of ['', 'Workshop light', 'Küchentür Werkstatt Erdgeschoß', '工作室', 'Lamp 💡']) {
      expect(labelBytes(sample)).toBe(utf8Length(sample));
    }
  });
});

describe('frontend copies of the Bluetooth contract', () => {
  it('names the Matter BLE service and characteristics like the contract', () => {
    expect({ serviceUuid: MATTER_SERVICE_UUID, c1: MATTER_C1, c2: MATTER_C2, c3: MATTER_C3 }).toEqual(MATTER_BLE);
    expect(MATTER_SERVICE_UUID.slice(0, 8)).toBe(MATTER_SERVICE.toString(16).padStart(8, '0'));
  });

  it('knows every carrier reason of the contract, in the same order', () => {
    expect(CARRIER_REASONS).toEqual(carrierReasonSchema.options);
  });

  it('has a text for every carrier reason', () => {
    for (const reason of CARRIER_REASONS) {
      expect(typeof textAt(en, `commissioning.carrier.${reason}`), reason).toBe('string');
      expect(typeof textAt(de, `commissioning.carrier.${reason}`), reason).toBe('string');
    }
  });

  it('counts bytes like the contract', () => {
    for (const sample of ['', 'Workshop-IoT', 'Küchentür', '工作室', 'Lamp 💡']) {
      expect(wifiUtf8Length(sample)).toBe(utf8Length(sample));
    }
  });

  it('accepts exactly the Wi-Fi credentials the contract accepts', () => {
    expect(MAX_WIFI_SSID_BYTES).toBe(CONTRACT_MAX_SSID_BYTES);
    const ssids = ['', 'a', 'Workshop-IoT', 'x'.repeat(32), 'x'.repeat(33), 'ü'.repeat(16), 'ü'.repeat(17)];
    const passphrases = [
      '',
      'short',
      'x'.repeat(7),
      'x'.repeat(8),
      'correct horse battery staple',
      'x'.repeat(63),
      'x'.repeat(64),
      'a1'.repeat(32),
      'A1'.repeat(32),
      'g1'.repeat(32),
      'x'.repeat(65),
      'ü'.repeat(4),
      'ü'.repeat(31),
      'ü'.repeat(32),
      'Passwort💡',
    ];
    for (const ssid of ssids) {
      for (const passphrase of passphrases) {
        const contract = wifiCredentialsSchema.safeParse({ ssid, passphrase }).success;
        expect(wifiSsidValid(ssid) && wifiPassphraseValid(passphrase), `${ssid} / ${passphrase}`).toBe(contract);
      }
    }
  });
});

describe('texts of the profile catalogue', () => {
  it.each([
    ['en', en],
    ['de', de],
  ])('has every catalogue text in %s', (_language, copy) => {
    expect(catalogueKeys.length).toBeGreaterThan(PROFILE_CATALOGUE.length * 3);
    for (const key of catalogueKeys) expect(typeof textAt(copy, key), key).toBe('string');
    for (const [own, shared] of enumKeys) {
      expect(typeof (textAt(copy, own) ?? textAt(copy, shared)), shared).toBe('string');
    }
  });

  it.each([
    ['en', en],
    ['de', de],
  ])('labels every primary profile in %s, legacy keys included', (_language, copy) => {
    for (const key of [...PRIMARY_PROFILES, ...Object.keys(LEGACY_PRIMARY_PROFILES)]) {
      expect(typeof textAt(copy, `profile.${key}`), `profile.${key}`).toBe('string');
    }
  });
});
