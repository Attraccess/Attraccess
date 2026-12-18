// The secret values of an HTTP device: stored encrypted, never answered by the API, and only ever sent to the server
// they were entered for. MQTT devices have none.
import type { CustomDeviceHeader, HttpDeviceDefinition } from '@attraccess/application-models';
import type { DefinitionIssue } from './definition-issue';
import { originOf, requestOrigin } from './http-address';

interface SecretSlot {
  path: (string | number)[];
  /** The same secret in another version of the definition: the connection, action or state it belongs to, and its name. */
  identity: string;
  /** The server it is sent to. */
  origin: string | null;
  value: string | null;
  set(value: string | null): void;
}

function headerSlots(
  headers: readonly CustomDeviceHeader[],
  path: (string | number)[],
  owner: string,
  origin: string | null,
): SecretSlot[] {
  const seen = new Map<string, number>();
  return headers.flatMap((header, index) => {
    const name = header.name.toLowerCase();
    const nth = seen.get(name) ?? 0;
    seen.set(name, nth + 1);
    if (!header.secret) return [];
    return [
      {
        path: [...path, 'headers', index, 'value'],
        identity: JSON.stringify([owner, 'header', name, nth]),
        origin,
        value: header.value,
        set: (value: string | null) => void (header.value = value),
      },
    ];
  });
}

/** Every secret of a definition. */
function secretSlots(definition: HttpDeviceDefinition): SecretSlot[] {
  const slots: SecretSlot[] = [];
  definition.connections.forEach((connection, index) => {
    const { login, headers, id } = connection;
    const [path, owner, origin] = [['connections', index], `connection ${id}`, originOf(connection.baseUrl)];
    if (login.type === 'basic') {
      slots.push({
        path: [...path, 'login', 'password'],
        identity: JSON.stringify([owner, 'password']),
        origin,
        value: login.password ?? null,
        set: (value) => void (login.password = value),
      });
    } else if (login.type === 'bearer') {
      slots.push({
        path: [...path, 'login', 'token'],
        identity: JSON.stringify([owner, 'token']),
        origin,
        value: login.token ?? null,
        set: (value) => void (login.token = value),
      });
    }
    slots.push(...headerSlots(headers, path, owner, origin));
  });
  definition.states.forEach(({ key, source }, index) => {
    const origin = requestOrigin(definition, source);
    slots.push(...headerSlots(source.headers, ['states', index, 'source'], `state ${key}`, origin));
  });
  definition.actions.forEach(({ key, request }, index) => {
    const origin = requestOrigin(definition, request);
    slots.push(...headerSlots(request.headers, ['actions', index, 'request'], `action ${key}`, origin));
  });
  return slots;
}

/** An empty secret has nothing to hide, and an empty text cannot be encrypted. */
const encrypted = (value: string, encrypt: (plaintext: string) => string) => (value === '' ? '' : encrypt(value));

/**
 * The definition as it is stored. A secret sent as null keeps what `stored` holds for it, unless it would now go to
 * another server: then it stays null and has to be entered again. `kept`: the paths of the secrets that were kept.
 */
export function sealSecrets(
  given: HttpDeviceDefinition,
  stored: HttpDeviceDefinition | null,
  encrypt: (plaintext: string) => string,
): { definition: HttpDeviceDefinition; issues: DefinitionIssue[]; kept: Set<string> } {
  const definition = structuredClone(given);
  const before = new Map((stored ? secretSlots(stored) : []).map((slot) => [slot.identity, slot]));
  const issues: DefinitionIssue[] = [];
  const kept = new Set<string>();
  for (const slot of secretSlots(definition)) {
    if (slot.value !== null) {
      slot.set(encrypted(slot.value, encrypt));
      continue;
    }
    const held = before.get(slot.identity);
    if (held && held.value !== null && held.origin !== null && held.origin === slot.origin) {
      slot.set(held.value);
      kept.add(slot.path.join('.'));
    } else {
      const moved = held && held.value !== null;
      issues.push({
        path: slot.path,
        message: moved
          ? 'The address changed. Enter this secret again, so it is not sent to another server unnoticed.'
          : 'Enter this secret.',
      });
    }
  }
  return { definition, issues, kept };
}

/** The definition as the API answers it: without secret values, and where one is stored. */
export function withoutSecrets(stored: HttpDeviceDefinition): {
  definition: HttpDeviceDefinition;
  storedSecrets: string[];
} {
  const definition = structuredClone(stored);
  const storedSecrets: string[] = [];
  for (const slot of secretSlots(definition)) {
    if (slot.value !== null) storedSecrets.push(slot.path.join('.'));
    slot.set(null);
  }
  return { definition, storedSecrets };
}
