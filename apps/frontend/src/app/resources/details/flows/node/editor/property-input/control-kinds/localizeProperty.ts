import type { EnumValue, Property } from '../ScalarPropertyInputs';

function translationFor<T>(translations: Record<string, T> | undefined, language: string): T | undefined {
  if (!translations) return undefined;
  return translations[language] ?? translations[language.split('-')[0]];
}

function localizeChoices(choices: EnumValue[] | undefined, language: string): EnumValue[] | undefined {
  if (!choices?.some((item) => item.translations)) return choices;
  return choices.map((item) => ({
    ...item,
    title: translationFor(item.translations, language)?.title ?? item.title,
  }));
}

/**
 * Applies a property's `translations` for the UI language: its title and description, and the titles of its
 * `oneOf` entries, also those of its items. Properties without translations are returned unchanged.
 */
export function localizeProperty<TValue>(schema: Property<TValue>, language: string): Property<TValue> {
  const translated = translationFor(schema.translations, language);
  const oneOf = localizeChoices(schema.oneOf, language);
  const itemChoices = localizeChoices(schema.items?.oneOf, language);
  const hasItemTexts = itemChoices !== schema.items?.oneOf;
  if (!translated && oneOf === schema.oneOf && !hasItemTexts) return schema;

  return {
    ...schema,
    title: translated?.title ?? schema.title,
    description: translated?.description ?? schema.description,
    oneOf,
    ...(schema.items && hasItemTexts ? { items: { ...schema.items, oneOf: itemChoices } } : {}),
  };
}
