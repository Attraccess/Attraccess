import type { EnumValue, Property } from '../ScalarPropertyInputs';

function translationFor<T>(translations: Record<string, T> | undefined, language: string): T | undefined {
  if (!translations) return undefined;
  return translations[language] ?? translations[language.split('-')[0]];
}

/**
 * Applies a property's `translations` for the UI language: its title and description, and the titles of its
 * `oneOf` entries. Properties without translations are returned unchanged.
 */
export function localizeProperty<TValue>(schema: Property<TValue>, language: string): Property<TValue> {
  const translated = translationFor(schema.translations, language);
  const hasOneOfTranslations = schema.oneOf?.some((item) => item.translations);
  if (!translated && !hasOneOfTranslations) return schema;

  const oneOf = hasOneOfTranslations
    ? schema.oneOf?.map((item): EnumValue => ({
        ...item,
        title: translationFor(item.translations, language)?.title ?? item.title,
      }))
    : schema.oneOf;
  return {
    ...schema,
    title: translated?.title ?? schema.title,
    description: translated?.description ?? schema.description,
    oneOf,
  };
}
