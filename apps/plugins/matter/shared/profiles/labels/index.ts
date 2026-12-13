// The texts of the profile catalogue (`profiles.*` keys of labelKey, outcome labels and enum values), in one place for
// the device page and the devices offered to flows. The frontend merges them into its copy; the backend describes the
// devices with them.
import de from './de.json';
import en from './en.json';

export type LabelLanguage = 'en' | 'de';
export const PROFILE_LABELS = { en, de } as const;

/** The text of a `profiles.…` key in a language, or undefined when there is none. */
export function profileLabel(key: string, lang: LabelLanguage = 'en'): string | undefined {
  const [root, ...path] = key.split('.');
  if (root !== 'profiles') return undefined;
  let node: unknown = PROFILE_LABELS[lang];
  for (const part of path) {
    if (!node || typeof node !== 'object' || !Object.hasOwn(node, part)) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/** The text in both languages; the key itself when it has no text. */
export function localized(key: string): { en: string; de: string } {
  const en = profileLabel(key, 'en') ?? key;
  return { en, de: profileLabel(key, 'de') ?? en };
}
