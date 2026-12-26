import { printersStorage } from './storage';

type Step = { op: string; table: string; field?: string; definition: { fields?: Record<string, unknown> } };

type Built = Step & {
  index?: unknown;
  definition: { primaryKey: unknown; indexes?: unknown[]; foreignKeys?: unknown[] };
};

// The host refuses the plugin when the migrations do not build exactly the declared tables, and no other test runs them.
describe('printers storage migrations', () => {
  it('add every column of the declared tables exactly once', () => {
    const built = new Map<string, string[]>();
    for (const step of printersStorage.migrations.flatMap((migration) => migration.steps) as unknown as Step[]) {
      if (step.op === 'addIndex') continue;
      const columns = built.get(step.table) ?? [];
      const added = step.op === 'createTable' ? Object.keys(step.definition.fields ?? {}) : [step.field];
      for (const name of added) expect(columns).not.toContain(name);
      built.set(step.table, [...columns, ...added]);
    }
    for (const [name, declared] of Object.entries(printersStorage.tables)) {
      expect([name, built.get(name)?.sort()]).toEqual([name, Object.keys(declared.fields).sort()]);
    }
  });

  it('build the declared keys, indexes and references', () => {
    const steps = printersStorage.migrations.flatMap((migration) => migration.steps) as unknown as Built[];
    const plain = (value: unknown) => JSON.parse(JSON.stringify(value ?? []));
    for (const [name, declared] of Object.entries(printersStorage.tables)) {
      const own = steps.filter((step) => step.table === name);
      const created = own.find((step) => step.op === 'createTable')?.definition;
      const indexes = [...(created?.indexes ?? []), ...own.flatMap((step) => step.index ?? [])];
      expect([name, plain(created?.primaryKey), plain(indexes), plain(created?.foreignKeys)]).toEqual([
        name,
        plain(declared.primaryKey),
        plain(declared.indexes),
        plain(declared.foreignKeys),
      ]);
    }
  });
});
