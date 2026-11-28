# plugins-frontend-ui

Shared frontend components and internationalization for the core and plugins.

## Plugin translations

Use `useTranslations` with plugin-owned English and German catalogs. The hook
subscribes to the core language store, so already-mounted pages, forms and slot
contributions update when the user selects a language in Attraccess.

```tsx
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';

const translations = { en, de };

export function DevicesPage() {
  const { t, language } = useTranslations(translations);
  return <h1>{t('devices.title')}</h1>;
}
```

Catalog strings support Handlebars interpolation (`{{name}}`) and plural
objects (`{ "one": "One device", "many": "{{count}} devices" }`). Missing German
keys fall back to English. Use the returned `language` for locale-dependent
date and number formatting. Translate labels and explanatory text; retain
user-entered names, identifiers and protocol values.

Interpolated values are inserted unescaped, because React escapes text itself:
`R&D <Lab>` shows as typed. Pass `useTranslations(translations, { escapeValues: true })`
only when the result is inserted as HTML (for example `dangerouslySetInnerHTML`);
never put unescaped `t()` output into an HTML sink, which includes code that parses
it as markup. `I18nTransComponent` maps only the tags written in the catalog to
components; tag-shaped text in a value, nested ones included, stays text.

The host and plugin federation configurations must share
`@attraccess/plugins-frontend-ui`. The official plugin build helper configures
this as a host-owned singleton with no remote fallback. Bundling a private
copy would create a separate language store. Plugins should not call
`detectAndSetLanguage` or persist an independent language preference: the core
owns detection and selection. Supported personal choices and browser languages
take precedence over the configured system default. The system default is the
fallback when neither has an English or German translation. Detection does not
persist a fallback as a personal choice.

Explicit selections are retained in memory when browser storage is unavailable.
Detection and system fallback resolution update the displayed language without
marking it as an explicit preference.

## Running unit tests

Run `nx test plugins-frontend-ui` to execute the unit tests via [Vitest](https://vitest.dev/).
