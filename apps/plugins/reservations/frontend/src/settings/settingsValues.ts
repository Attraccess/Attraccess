import type { ResourceSettings, ResourceSettingsValues } from '../lib/types';

/** A setting the plugin stores per resource. */
export type SettingsField = keyof ResourceSettingsValues;

export const toValues = (settings: ResourceSettings): ResourceSettingsValues => {
  const { resourceId: _resourceId, isDoor: _isDoor, ...values } = settings;
  void _resourceId;
  void _isDoor;
  return values;
};

/** The given fields of a settings object, in one value that compares equal when nothing changed. */
export const comparable = (values: ResourceSettingsValues, fields: readonly SettingsField[]): string =>
  JSON.stringify(
    fields.map((field) =>
      field === 'bookableHours'
        ? // Weekdays without ranges mean the same as absent ones, so they must not count as a change.
          Object.fromEntries(
            Object.entries(values.bookableHours)
              .filter(([, ranges]) => ranges && ranges.length > 0)
              .sort(([a], [b]) => a.localeCompare(b)),
          )
        : values[field],
    ),
  );

export const pick = <F extends SettingsField>(values: ResourceSettingsValues, fields: readonly F[]) =>
  Object.fromEntries(fields.map((field) => [field, values[field]])) as Pick<ResourceSettingsValues, F>;

/** The fields whose value in `values` differs from `server`; bookable hours are compared by their ranges. */
export const changedFields = <F extends SettingsField>(
  values: ResourceSettingsValues,
  server: ResourceSettingsValues,
  fields: readonly F[],
): F[] => fields.filter((field) => comparable(values, [field]) !== comparable(server, [field]));
