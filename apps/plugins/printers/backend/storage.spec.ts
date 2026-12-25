import { printersStorage } from './storage';

type Step = { op: string; table: string; field?: string; definition: { fields?: Record<string, unknown> } };

// The host refuses the plugin when the migrations do not build exactly the declared tables, and no other test runs them.
describe('printers storage migrations', () => {
  it('add every column of the declared tables exactly once', () => {
    const built = new Map<string, string[]>();
    for (const step of printersStorage.migrations.flatMap((migration) => migration.steps) as unknown as Step[]) {
      const columns = built.get(step.table) ?? [];
      const added = step.op === 'createTable' ? Object.keys(step.definition.fields ?? {}) : [step.field];
      for (const name of added) expect(columns).not.toContain(name);
      built.set(step.table, [...columns, ...added]);
    }
    for (const [name, declared] of Object.entries(printersStorage.tables)) {
      expect([name, built.get(name)?.sort()]).toEqual([name, Object.keys(declared.fields).sort()]);
    }
  });
});
