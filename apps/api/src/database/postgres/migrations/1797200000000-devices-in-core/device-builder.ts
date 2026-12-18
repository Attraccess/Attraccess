// The HTTP device, or the MQTT device of one server, of one resource or one global flow. Equal connections, actions and
// events are shared.
import type {
  CustomDeviceActionDefinition,
  CustomDeviceConnection,
  CustomDeviceDefinition,
  CustomDeviceEventDefinition,
  CustomDeviceHeader,
  CustomDeviceLogin,
} from './types';
import { shortText, uniqueKey, uniqueName } from './names';
import type { OnlineReport } from './online-reports';

export type ActionInput = Omit<CustomDeviceActionDefinition, 'key' | 'name'>;
export type EventInput = Omit<CustomDeviceEventDefinition, 'key' | 'name'>;
export type HttpConnectionInput = Pick<
  Extract<CustomDeviceConnection, { kind: 'http' }>,
  'baseUrl' | 'login' | 'headers'
>;

const LIMITS = { connections: 100, entries: 500 };

type Named = { key: string; name: string };

/** One list of things with a key and a name, each content once. */
class Entries<T extends object> {
  readonly all: (T & Named)[] = [];
  private readonly keys = new Map<string, string>();

  /** Null when the device cannot take another one. */
  add(name: string, input: T): string | null {
    const content = JSON.stringify(input);
    const known = this.keys.get(content);
    if (known) return known;
    if (this.all.length >= LIMITS.entries) return null;
    const key = uniqueKey(name, new Set(this.all.map((entry) => entry.key)));
    const taken = new Set(this.all.map((entry) => entry.name));
    this.all.push({ ...input, key, name: uniqueName(name, taken) });
    this.keys.set(content, key);
    return key;
  }
}

/** Encrypts the values that must not be readable in the database. */
export type Encrypt = (value: string) => string;

const sealedHeaders = (headers: readonly CustomDeviceHeader[], encrypt: Encrypt): CustomDeviceHeader[] =>
  headers.map((header) => (header.secret && header.value ? { ...header, value: encrypt(header.value) } : header));

function sealedLogin(login: CustomDeviceLogin, encrypt: Encrypt): CustomDeviceLogin {
  if (login.type === 'basic') return { ...login, password: encrypt(login.password ?? '') };
  return login.type === 'bearer' ? { ...login, token: encrypt(login.token ?? '') } : login;
}

export class DeviceBuilder {
  private readonly connections: CustomDeviceConnection[] = [];
  private readonly connectionIds = new Map<string, string>();
  private readonly actions = new Entries<ActionInput>();
  private readonly events = new Entries<EventInput>();
  private availability: CustomDeviceDefinition['availability'] = null;

  get isEmpty(): boolean {
    return this.actions.all.length === 0 && this.events.all.length === 0 && this.availability === null;
  }

  /** Null when the device cannot take another one. */
  mqttConnection(serverId: number): string | null {
    return this.connection(`mqtt ${serverId}`, `mqtt_${serverId}`, (id) => ({ id, kind: 'mqtt', serverId }));
  }

  httpConnection(input: HttpConnectionInput): string | null {
    const host = shortText(input.baseUrl.replace(/^https?:\/\//i, ''), 60);
    return this.connection(JSON.stringify(input), `http_${host}`, (id) => ({ id, kind: 'http', ...input }));
  }

  private connection(content: string, name: string, create: (id: string) => CustomDeviceConnection): string | null {
    const known = this.connectionIds.get(content);
    if (known) return known;
    if (this.connections.length >= LIMITS.connections) return null;
    const id = uniqueKey(name, new Set(this.connections.map((connection) => connection.id)));
    this.connections.push(create(id));
    this.connectionIds.set(content, id);
    return id;
  }

  /** How the device says whether it is online. Called before anything else, so there is room for the connection. */
  reportsOnline({ serverId, ...report }: OnlineReport): void {
    const connectionId = this.mqttConnection(serverId);
    if (connectionId) this.availability = { connectionId, ...report };
  }

  action = (name: string, input: ActionInput): string | null => this.actions.add(name, input);
  event = (name: string, input: EventInput): string | null => this.events.add(name, input);

  definition(encrypt: Encrypt): CustomDeviceDefinition {
    const used = new Set([
      ...this.actions.all.map(({ request }) => request.connectionId),
      ...this.events.all.map(({ connectionId }) => connectionId),
      ...(this.availability ? [this.availability.connectionId] : []),
    ]);
    return {
      type: 'other',
      model: null,
      discoveryId: null,
      connections: this.connections
        .filter(({ id }) => used.has(id))
        .map((connection) =>
          connection.kind === 'mqtt'
            ? connection
            : {
                ...connection,
                login: sealedLogin(connection.login, encrypt),
                headers: sealedHeaders(connection.headers, encrypt),
              },
        ),
      availability: this.availability,
      states: [],
      events: this.events.all,
      actions: this.actions.all.map((action) =>
        action.request.kind === 'http'
          ? { ...action, request: { ...action.request, headers: sealedHeaders(action.request.headers, encrypt) } }
          : action,
      ),
    };
  }
}
