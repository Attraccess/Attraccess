// The page keeps its own copies of a few backend and contract constants, so the bundle does not pull in the backend or
// zod. These checks fail when a copy drifts from its source, or when the shared profile catalogue names a text the
// page does not have (it would otherwise show a raw key).
import {
  FEATURE_FAMILIES as CONTRACT_FAMILIES,
  MAX_NODE_LABEL_BYTES,
  SERVICE_TOKEN_PATTERN,
  utf8Length,
} from '@attraccess/matter-contract';
import { describe, expect, it } from 'vitest';
import { MATTER_COPY } from './i18n';
import { LEGACY_PRIMARY_PROFILES, PRIMARY_PROFILES, PROFILE_CATALOGUE } from '../../shared/profiles';
import { FEATURE_FAMILIES } from './capabilities';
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
