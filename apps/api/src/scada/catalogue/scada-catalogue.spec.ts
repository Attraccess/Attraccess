import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCADA_CATALOGUE, SCADA_SCHEMA_VERSION } from './scada-catalogue';

const entries = Object.entries(SCADA_CATALOGUE).flatMap(([scope, metrics]) =>
  Object.entries(metrics).map(([name, metric]) => `${scope} ${name} ${metric.type} ${metric.category}`),
);

describe('SCADA metric catalogue', () => {
  // The public contract of schema version 1. A line that changes or disappears breaks SCADA projects that are
  // already built on it: add lines, never rename, retype or remove one (see the docs' stability policy).
  it('keeps every published metric name, type and category', () => {
    expect(SCADA_SCHEMA_VERSION).toBe(1);
    expect(entries.sort()).toMatchSnapshot();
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
