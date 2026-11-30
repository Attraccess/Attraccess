import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RELEASE_DENIAL_REASONS, ReleaseOutcome, type UsageSessionEndReason } from '@attraccess/application-models';
import { RESOURCE_STATUS_CODES, SCADA_CATALOGUE, SCADA_SCHEMA_VERSION } from './scada-catalogue';
import {
  FROZEN_V1_END_REASONS,
  FROZEN_V1_METRICS,
  FROZEN_V1_RELEASE_DENIAL_REASONS,
  FROZEN_V1_RELEASE_OUTCOMES,
  FROZEN_V1_RESOURCE_STATUS_CODES,
} from './scada-catalogue-v1.test-fixture';

const entries = Object.entries(SCADA_CATALOGUE).flatMap(([scope, metrics]) =>
  Object.entries(metrics).map(
    ([name, metric]) => `${scope} ${name} ${metric.type} ${metric.category}${metric.personal ? ' personal' : ''}`,
  ),
);

/**
 * Every end reason. `UsageSessionEndReason` is a type only, so this list is checked by the compiler, not at run time:
 * a missing or an extra value fails to type-check (in an editor or with `tsc`; Jest does not type-check).
 */
const END_REASONS: Record<UsageSessionEndReason, true> = {
  user: true,
  supervisor: true,
  admin: true,
  takeover: true,
  auto_end: true,
  flow: true,
};

describe('SCADA metric catalogue', () => {
  // The public contract of schema version 1. A line that changes or disappears breaks SCADA projects that are
  // already built on it: add lines, never rename, retype or remove one (see the docs' stability policy).
  it('keeps every published metric name, type, category and personal flag', () => {
    expect(SCADA_SCHEMA_VERSION).toBe(1);
    expect(entries.sort()).toMatchSnapshot();
  });

  it('keeps every enum value SCADA projects compare against', () => {
    expect({
      resourceStatusCodes: RESOURCE_STATUS_CODES,
      releaseOutcomes: Object.values(ReleaseOutcome),
      releaseDenialReasons: RELEASE_DENIAL_REASONS,
      endReasons: Object.keys(END_REASONS),
    }).toMatchSnapshot();
  });

  // The snapshot above can be accepted with `jest -u`; this list cannot.
  it('still has every metric of the frozen version 1 list, with its type', () => {
    const named = Object.entries(SCADA_CATALOGUE).flatMap(([scope, metrics]) =>
      Object.entries(metrics).map(([name, metric]) => `${scope} ${name} ${metric.type}`),
    );
    expect(FROZEN_V1_METRICS.filter((entry) => !named.includes(entry))).toEqual([]);
  });

  it('still has every enum value of the frozen version 1 list', () => {
    expect(RESOURCE_STATUS_CODES).toMatchObject(FROZEN_V1_RESOURCE_STATUS_CODES);
    expect(RELEASE_DENIAL_REASONS).toEqual(expect.arrayContaining(FROZEN_V1_RELEASE_DENIAL_REASONS));
    expect(Object.values(ReleaseOutcome)).toEqual(expect.arrayContaining(FROZEN_V1_RELEASE_OUTCOMES));
    expect(Object.keys(END_REASONS)).toEqual(expect.arrayContaining(FROZEN_V1_END_REASONS));
  });

  const repository = join(__dirname, '..', '..', '..', '..', '..');
  it.each(['docs/en/devices/mqtt/sparkplug-b.md', 'docs/de/mqtt/sparkplug-b.md'])(
    '%s lists every metric with its type',
    (path) => {
      const page = readFileSync(join(repository, path), 'utf8');
      const documented = new Set(
        [...page.matchAll(/^\| `([^`]+)` +\| +([A-Za-z0-9]+) +\|/gm)].map((row) => `${row[1]} ${row[2]}`),
      );
      const missing = Object.values(SCADA_CATALOGUE)
        .flatMap((metrics) => Object.entries(metrics))
        .map(([name, metric]) => `${name} ${metric.type}`)
        .filter((entry) => !documented.has(entry));
      expect(missing).toEqual([]);
    },
  );
});
