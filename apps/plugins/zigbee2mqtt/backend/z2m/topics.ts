// The names that become part of an MQTT topic. They come from people and from MQTT, so none may widen or redirect one.

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const WILDCARD = /[+#]/;

/** A base topic such as `zigbee2mqtt` or `house/floor/zigbee`; null when it cannot be one. */
export function baseTopic(value: string): string | null {
  let topic = value.trim();
  // Not a regular expression: one that looks for trailing slashes takes quadratic time on many of them.
  while (topic.endsWith('/')) topic = topic.slice(0, -1);
  if (!topic || topic.length > 200 || WILDCARD.test(topic) || CONTROL.test(topic)) return null;
  if (topic.startsWith('$') || topic.split('/').some((level) => level === '')) return null;
  return topic;
}

/** A name as Zigbee2MQTT reports it, safe to publish below the base topic. It may hold `/`. */
export function isPublishable(name: string): boolean {
  if (!name || name.length > 500 || WILDCARD.test(name) || CONTROL.test(name)) return false;
  const levels = name.split('/');
  return levels.every((level) => level !== '') && levels[0] !== 'bridge';
}

/** A name a person types here. No `/`: it would become another topic. Null when it cannot be used. */
export function newName(value: string): string | null {
  const name = value.trim();
  if (name.includes('/') || !isPublishable(name) || name.length > 100) return null;
  // Zigbee2MQTT refuses these: they read as an endpoint.
  if (/^\d+$/.test(name)) return null;
  return ['set', 'get', 'availability'].includes(name) ? null : name;
}

/** `name` when no other one is taken, otherwise `name 2`, `name 3`… */
export function uniqueName(wanted: string, taken: ReadonlySet<string>): string {
  const base = newName(wanted.replace(/[/+#]/g, ' ').slice(0, 90)) ?? 'Zigbee device';
  const lower = new Set([...taken].map((name) => name.toLowerCase()));
  let candidate = base;
  for (let number = 2; lower.has(candidate.toLowerCase()); number += 1) candidate = `${base} ${number}`;
  return candidate;
}
