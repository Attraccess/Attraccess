// The texts of the profile catalogue (`profiles.*` keys of labelKey, outcome labels and enum values), in one place for
// the device page and the flow node. The frontend merges them into its copy; the backend reads them for node schemas.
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

/** The English text with its German translation, for a flow node schema; the key itself when it has no text. */
export function localized(key: string): { title: string; translations: { de: { title: string } } } {
  const title = profileLabel(key, 'en') ?? key;
  return { title, translations: { de: { title: profileLabel(key, 'de') ?? title } } };
}
