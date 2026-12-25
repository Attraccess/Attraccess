// The names that become part of an MQTT topic. They come from people and from MQTT, so none may widen or redirect one.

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
export function baseTopicProblem(value: string): string | null {
  const topic = withoutTrailingSlashes(value);
  if (!topic) return 'it is empty or only slashes';
  if (topic.length > 200) return 'it is longer than 200 characters';
  if (WILDCARD.test(topic)) return 'it must not hold + or #';
  if (CONTROL.test(topic)) return 'it must not hold control characters';
  if (topic.startsWith('$')) return 'it must not start with $';
  return topic.split('/').some((level) => level === '') ? 'it must not start with / or hold //' : null;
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
export function newNameProblem(value: string): string | null {
  const name = value.trim();
  if (!name) return 'it is empty';
  // A `/` would make it another topic.
  if (/[/+#]/.test(name)) return 'it must not hold /, + or #';
  if (CONTROL.test(name)) return 'it must not hold control characters';
  if (name.length > 100) return 'it is longer than 100 characters';
  // Zigbee2MQTT refuses these: they read as an endpoint.
  if (/^\d+$/.test(name)) return 'it is only digits, which Zigbee2MQTT reads as an endpoint';
  return ['set', 'get', 'availability', 'bridge'].includes(name) ? `Zigbee2MQTT reserves the word "${name}"` : null;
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
