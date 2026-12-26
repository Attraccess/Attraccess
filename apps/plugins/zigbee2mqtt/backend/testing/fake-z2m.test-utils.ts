// Zigbee2MQTT 2.x as far as this plugin talks to it: the `bridge/` topics, requests with their responses, `set` and
// `get`. Device states are not retained and every report repeats what is cached, as by default.
import type { FakeBroker } from './fake-broker.test-utils';
import { fakeDevice } from './devices.fixture';

export const COORDINATOR = '0x00124b00aaaaaaaa';

type Json = Record<string, unknown>;
type FakeDevice = ReturnType<typeof fakeDevice>;

interface FakeGroup {
  id: number;
  friendly_name: string;
  members: { ieee_address: string; endpoint: number }[];
}

export class FakeZ2m {
  devices: FakeDevice[] = [];
  groups: FakeGroup[] = [];
  readonly cache = new Map<string, Json>();
  permitJoinEnd: number | null = null;
  output = 'json';
  /** Requests answer with this error. */
  readonly errors = new Map<string, string>();
  /** Requests that get no answer from here: the test gives it. */
  readonly unanswered = new Set<string>();
  /** `set` changes nothing and reports nothing. */
  silent = false;
  private readonly stop: () => void;

  constructor(
    readonly broker: FakeBroker,
    readonly serverId = 1,
    readonly base = 'zigbee2mqtt',
  ) {
    const client = (serverId: number, topic: string, payload: string) => this.receive(serverId, topic, payload);
    broker.clients.add(client);
    this.stop = () => broker.clients.delete(client);
  }

  close(): void {
    this.stop();
  }

  send(topic: string, payload: unknown, retain = false): void {
    this.broker.deliver(
      this.serverId,
      `${this.base}/${topic}`,
      typeof payload === 'string' ? payload : JSON.stringify(payload),
      retain,
    );
  }

  info(): void {
    this.send(
      'bridge/info',
      {
        version: '2.14.4',
        coordinator: { ieee_address: COORDINATOR, type: 'ZStack3x0' },
        permit_join: this.permitJoinEnd !== null,
        ...(this.permitJoinEnd === null ? {} : { permit_join_end: this.permitJoinEnd }),
        config: { advanced: { output: this.output } },
      },
      true,
    );
  }

  list(): void {
    this.send(
      'bridge/devices',
      [{ ieee_address: COORDINATOR, friendly_name: 'Coordinator', type: 'Coordinator' }, ...this.devices],
      true,
    );
    this.send('bridge/groups', this.groups, true);
  }

  online(): void {
    this.send('bridge/state', { state: 'online' }, true);
    this.info();
    this.list();
  }

  offline(): void {
    this.send('bridge/state', { state: 'offline' }, true);
  }

  private nameOf(ieee: string): string {
    return this.devices.find((device) => device.ieee_address === ieee)?.friendly_name ?? ieee;
  }

  /** A report of a device: everything cached, plus what is new. */
  report(name: string, values: Json): void {
    const kept = { ...values };
    delete kept['action'];
    this.cache.set(name, { ...this.cache.get(name), ...kept });
    this.send(name, { ...this.cache.get(name), ...values, linkquality: 120 });
  }

  /** Zigbee2MQTT lists a device as soon as it joins, without knowing what it is, and only then says so. */
  join(ieee: string, device?: FakeDevice): void {
    const event = (type: string, status?: string) =>
      this.send('bridge/event', {
        type,
        data: { ieee_address: ieee, friendly_name: ieee, ...(status ? { status } : {}) },
      });
    if (!this.devices.some((entry) => entry.ieee_address === ieee)) {
      const unknown = { ...fakeDevice(ieee, ieee, []), supported: false, interview_state: 'IN_PROGRESS' };
      this.devices.push({ ...unknown, definition: null } as unknown as FakeDevice);
      this.list();
    }
    event('device_joined');
    event('device_interview', 'started');
    if (!device) return;
    this.devices = [...this.devices.filter((entry) => entry.ieee_address !== ieee), device];
    this.list();
    event('device_interview', 'successful');
  }

  private respond(command: string, request: Json, data: Json, error?: string): void {
    this.send(`bridge/response/${command}`, {
      data: error ? {} : data,
      status: error ? 'error' : 'ok',
      ...(error ? { error } : {}),
      ...(request['transaction'] ? { transaction: request['transaction'] } : {}),
    });
  }

  private receive(serverId: number, topic: string, payload: string): void {
    if (serverId !== this.serverId || !topic.startsWith(`${this.base}/`)) return;
    const rest = topic.slice(this.base.length + 1);
    const message = JSON.parse(payload) as Json;
    if (rest.startsWith('bridge/request/')) return this.request(rest.slice('bridge/request/'.length), message);
    const [, name, kind] = /^(.+)\/(set|get)$/.exec(rest) ?? [];
    if (!name || this.silent) return;
    if (kind === 'get') return this.report(name, {});
    const values = Object.fromEntries(
      Object.entries(message).map(([key, value]) => {
        if (key.startsWith('state') && value === 'TOGGLE') {
          return [key, this.cache.get(name)?.[key] === 'ON' ? 'OFF' : 'ON'];
        }
        return [key, value];
      }),
    );
    this.report(name, values);
  }

  private request(command: string, request: Json): void {
    if (this.unanswered.has(command)) return;
    const error = this.errors.get(command);
    if (error) return this.respond(command, request, {}, error);
    const id = String(request['id'] ?? '');
    if (command === 'permit_join') {
      this.permitJoinEnd = Number(request['time']) > 0 ? Date.now() + Number(request['time']) * 1000 : null;
      this.info();
    } else if (command === 'device/rename') {
      const device = this.devices.find((entry) => entry.friendly_name === request['from']);
      if (!device) return this.respond(command, request, {}, `Device '${String(request['from'])}' does not exist`);
      const cached = this.cache.get(device.friendly_name);
      this.cache.delete(device.friendly_name);
      device.friendly_name = String(request['to']);
      this.list();
      if (cached) this.report(device.friendly_name, cached);
    } else if (command === 'device/remove') {
      this.cache.delete(this.nameOf(id));
      this.devices = this.devices.filter((device) => device.ieee_address !== id);
      this.list();
    }
    this.respond(command, request, request);
  }
}
