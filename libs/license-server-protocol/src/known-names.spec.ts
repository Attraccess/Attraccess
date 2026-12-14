import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KNOWN_LICENSE_LIMITS, KNOWN_LICENSE_MODULES, isKnownLicenseLimit, isKnownLicenseModule } from './known-names';

const repoRoot = join(__dirname, '../../..');

/** The string values of an enum declared in a source file. */
function enumValues(file: string, enumName: string): string[] {
  // Comments go first: a `}` in a doc comment inside the enum would end the match early.
  const source = readFileSync(join(repoRoot, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  const body = new RegExp(`enum ${enumName} \\{([^}]*)\\}`).exec(source)?.[1] ?? '';
  return [...body.matchAll(/=\s*'([^']+)'/g)].map((match) => match[1]);
}

function pluginModules(): string[] {
  const root = join(repoRoot, 'apps/plugins');
  return readdirSync(root)
    .map((dir) => join(root, dir, 'plugin.json'))
    .filter((file) => existsSync(file))
    .flatMap(
      (file) => (JSON.parse(readFileSync(file, 'utf8')) as { license?: { modules?: string[] } }).license?.modules ?? [],
    );
}

const names = (list: readonly { name: string }[]) => list.map((entry) => entry.name).sort();

describe('known license names', () => {
  it('lists every core module of the API and every plugin module', () => {
    const expected = [
      ...enumValues('apps/api/src/license/license.service.ts', 'LicenseModuleType'),
      ...pluginModules(),
    ];
    expect(expected.length).toBeGreaterThan(5);
    expect(names(KNOWN_LICENSE_MODULES)).toEqual([...new Set(expected)].sort());
  });

  it('lists every usage limit of the API', () => {
    const expected = enumValues('apps/api/src/license/license.service.ts', 'LicenseUsageLimitType');
    expect(expected).toHaveLength(2);
    expect(names(KNOWN_LICENSE_LIMITS)).toEqual([...expected].sort());
  });

  it('checks names', () => {
    expect(isKnownLicenseModule('wago')).toBe(true);
    expect(isKnownLicenseModule('users')).toBe(false);
    expect(isKnownLicenseLimit('users')).toBe(true);
    expect(isKnownLicenseLimit('wago')).toBe(false);
  });
});
