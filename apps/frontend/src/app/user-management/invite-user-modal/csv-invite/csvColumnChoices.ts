import type { CsvColumnMapping } from './CsvFieldMapping';

/** The chosen columns, and the choices the last read file cleared. */
export interface CsvColumnChoices {
  mapping: CsvColumnMapping;
  cleared: (keyof CsvColumnMapping)[];
}

/** Keeps each choice whose column the file has and clears the others. */
export function clearMissingColumns(mapping: CsvColumnMapping, headers: string[]): CsvColumnChoices {
  const kept = { ...mapping };
  const cleared: (keyof CsvColumnMapping)[] = [];
  for (const key of ['emailKey', 'usernameKey', 'firstNameKey', 'lastNameKey', 'roleKeyColumn'] as const) {
    const column = kept[key];
    if (column && !headers.includes(column)) {
      delete kept[key];
      cleared.push(key);
    }
  }
  return { mapping: kept, cleared };
}
