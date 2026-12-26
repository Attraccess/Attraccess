import type { CsvColumnMapping } from './CsvFieldMapping';

/** Translation key of each field's name without "(optional)", in form order. */
export const COLUMN_FIELD_NAME_KEYS: Record<keyof CsvColumnMapping, string> = {
  emailKey: 'inputs.fieldMapping.email',
  usernameKey: 'inputs.fieldMapping.username',
  firstNameKey: 'errors.fields.firstName',
  lastNameKey: 'errors.fields.lastName',
  roleKeyColumn: 'errors.fields.roleColumn',
};

/**
 * Splits the administrator's choices into those the file has a column for and the fields whose column it lacks.
 * A file without readable headers lacks none: the server's refusal explains what is wrong with it.
 */
export function matchChoicesToHeaders(chosen: CsvColumnMapping, headers: string[]) {
  const mapping = { ...chosen };
  const missing: (keyof CsvColumnMapping)[] = [];
  if (headers.some(Boolean)) {
    for (const key of Object.keys(COLUMN_FIELD_NAME_KEYS) as (keyof CsvColumnMapping)[]) {
      const column = chosen[key];
      if (column && !headers.includes(column)) {
        delete mapping[key];
        missing.push(key);
      }
    }
  }
  return { mapping, missing };
}
