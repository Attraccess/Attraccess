import { KNOWN_LICENSE_MODULES } from '@attraccess/license-server-protocol/known-names';
import { describe, expect, it } from 'vitest';
import de from './translations/de.json';
import en from './translations/en.json';
import licenseDe from '../../app/settings/sections/license/de.json';
import licenseEn from '../../app/settings/sections/license/en.json';

// Balena is no license key module: the API adds it on Balena devices, so the shared list leaves it out.
const MODULES = [...KNOWN_LICENSE_MODULES.map(({ name }) => name), 'balena'];

describe.each([
  ['en', en, licenseEn],
  ['de', de, licenseDe],
])('license module texts (%s)', (_language, names, license) => {
  it.each(MODULES)('names and describes %s', (module) => {
    const texts = license.moduleTexts as Record<string, { description?: string }>;
    expect((names.moduleNames as Record<string, string>)[module]).toBeTruthy();
    expect(texts[module]?.description).toBeTruthy();
  });
});
