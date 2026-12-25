// The names that become part of an MQTT topic. They come from people and from MQTT, so none may widen or redirect one.
import type { Text } from '../refusals';

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const WILDCARD = /[+#]/;

const withoutTrailingSlashes = (value: string): string => {
  let topic = value.trim();
  // Not a regular expression: one that looks for trailing slashes takes quadratic time on many of them.
  while (topic.endsWith('/')) topic = topic.slice(0, -1);
  return topic;
};

/** Why a text cannot be a base topic, as the end of a sentence; null when it can. */
export function baseTopicProblem(value: string): Text | null {
  const topic = withoutTrailingSlashes(value);
  if (!topic) return { en: 'it is empty or only slashes', de: 'es ist leer oder besteht nur aus Schrägstrichen' };
  if (topic.length > 200) return { en: 'it is longer than 200 characters', de: 'es ist länger als 200 Zeichen' };
  if (WILDCARD.test(topic)) return { en: 'it must not hold + or #', de: 'es darf weder + noch # enthalten' };
  if (CONTROL.test(topic)) {
    return { en: 'it must not hold control characters', de: 'es darf keine Steuerzeichen enthalten' };
  }
  if (topic.startsWith('$')) return { en: 'it must not start with $', de: 'es darf nicht mit $ beginnen' };
  return topic.split('/').some((level) => level === '')
    ? { en: 'it must not start with / or hold //', de: 'es darf nicht mit / beginnen und kein // enthalten' }
    : null;
}

/** A base topic such as `zigbee2mqtt` or `house/floor/zigbee`; null when it cannot be one. */
export function baseTopic(value: string): string | null {
  return baseTopicProblem(value) ? null : withoutTrailingSlashes(value);
}

/** A name as Zigbee2MQTT reports it, safe to publish below the base topic. It may hold `/`. */
export function isPublishable(name: string): boolean {
  if (!name || name.length > 500 || WILDCARD.test(name) || CONTROL.test(name)) return false;
  const levels = name.split('/');
  return levels.every((level) => level !== '') && levels[0] !== 'bridge';
}

/** Why a name a person types cannot be used, as the end of a sentence; null when it can. */
export function newNameProblem(value: string): Text | null {
  const name = value.trim();
  if (!name) return { en: 'it is empty', de: 'er ist leer' };
  // A `/` would make it another topic.
  if (/[/+#]/.test(name)) return { en: 'it must not hold /, + or #', de: 'er darf weder /, + noch # enthalten' };
  if (CONTROL.test(name)) {
    return { en: 'it must not hold control characters', de: 'er darf keine Steuerzeichen enthalten' };
  }
  if (name.length > 100) return { en: 'it is longer than 100 characters', de: 'er ist länger als 100 Zeichen' };
  // Zigbee2MQTT refuses these: they read as an endpoint.
  if (/^\d+$/.test(name)) {
    return {
      en: 'it is only digits, which Zigbee2MQTT reads as an endpoint',
      de: 'er besteht nur aus Ziffern, was Zigbee2MQTT als Endpunkt liest',
    };
  }
  return ['set', 'get', 'availability', 'bridge'].includes(name)
    ? { en: `Zigbee2MQTT reserves the word "${name}"`, de: `Zigbee2MQTT reserviert das Wort „${name}“` }
    : null;
}

/** A name a person types here; null when it cannot be used. */
export const newName = (value: string): string | null => (newNameProblem(value) ? null : value.trim());

/** `name` when no other one is taken, otherwise `name 2`, `name 3`… */
export function uniqueName(wanted: string, taken: ReadonlySet<string>): string {
  const base = newName(wanted.replace(/[/+#]/g, ' ').slice(0, 90)) ?? 'Zigbee device';
  const lower = new Set([...taken].map((name) => name.toLowerCase()));
  let candidate = base;
  for (let number = 2; lower.has(candidate.toLowerCase()); number += 1) candidate = `${base} ${number}`;
  return candidate;
}
