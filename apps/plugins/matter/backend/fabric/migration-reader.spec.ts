import { f, step } from '@attraccess/plugins-backend-sdk';
import { MATTER_STORAGE } from '../plugin-storage/tables';
import { schemaNameOf, storageSchemaName } from './migration-reader';

describe('Matter storage schema identity (backup compatibility)', () => {
  it('names version 6, the last migration that adds columns; version 2 only added indexes', () => {
    expect(MATTER_STORAGE.migrations.length).toBe(6);
    // Backups made by 1.x and by earlier 2.x builds carry the 1.x name; they restore onto this one (see format.spec).
    expect(storageSchemaName()).toBe('v6:command-execution');
    expect(schemaNameOf({ ...MATTER_STORAGE, migrations: MATTER_STORAGE.migrations.slice(0, 5) })).toBe(
      'v5:energy-counter-events',
    );
    expect(schemaNameOf({ ...MATTER_STORAGE, migrations: MATTER_STORAGE.migrations.slice(0, 4) })).toBe(
      'v4:subscription-health',
    );
    expect(schemaNameOf({ ...MATTER_STORAGE, migrations: MATTER_STORAGE.migrations.slice(0, 3) })).toBe(
      'v3:node-administrators',
    );
    expect(schemaNameOf({ ...MATTER_STORAGE, migrations: MATTER_STORAGE.migrations.slice(0, 2) })).toBe(
      'CreateMatterBackup1793900002000',
    );
  });

  it('names the last migration that changes rows: a column or a data step', () => {
    const withColumn = {
      ...MATTER_STORAGE,
      migrations: [
        ...MATTER_STORAGE.migrations,
        { version: 7, name: 'note', steps: [step.addColumn('nodes', 'note', f.text().optional())] },
        { version: 8, name: 'index', steps: [step.addIndex('nodes', { fields: ['note'] })] },
      ],
    };
    expect(schemaNameOf(withColumn)).toBe('v7:note');
    const withData = {
      ...MATTER_STORAGE,
      migrations: [...MATTER_STORAGE.migrations, { version: 7, name: 'fill', data: async () => undefined }],
    };
    expect(schemaNameOf(withData)).toBe('v7:fill');
  });

  it('names a migration that adds a unique index or drops an index, since rows must meet a new rule', () => {
    const unique = {
      ...MATTER_STORAGE,
      migrations: [
        ...MATTER_STORAGE.migrations,
        { version: 7, name: 'unique', steps: [step.addIndex('nodes', { fields: ['nodeId'], unique: true })] },
      ],
    };
    expect(schemaNameOf(unique)).toBe('v7:unique');
    const dropped = {
      ...MATTER_STORAGE,
      migrations: [...MATTER_STORAGE.migrations, { version: 7, name: 'drop', steps: [step.dropIndex('nodes', 'x')] }],
    };
    expect(schemaNameOf(dropped)).toBe('v7:drop');
  });
});
