import type { SearchOption } from '../shared/SearchSelect';

/** Printing profiles to choose from, each with its layer height. */
export const processOptions = (
  processes: readonly { key: string; name: string; layerHeight: number | null }[],
  language: string,
  t: (key: string, values?: Record<string, string>) => string,
): SearchOption[] =>
  processes.map(({ key, name, layerHeight }) => ({
    value: key,
    label: name,
    hint:
      layerHeight === null ? undefined : t('slicer.choices.layer', { height: layerHeight.toLocaleString(language) }),
  }));
