import type { WagoConfigurationSnapshot } from '../../configuration/model';
import type { FakeBroker } from './fake-broker.test-fixture';

export type FakeChannel = Partial<WagoConfigurationSnapshot['logicalChannels'][number]> & { id: string };

export const MQTT_SERVER = 2;
export const HARDWARE_ID = 'cc100-01';
export const STREAM_A = '11111111-1111-4111-8111-111111111111';
export const STREAM_B = '22222222-2222-4222-8222-222222222222';

type Acknowledgement = { status: 'accepted' | 'duplicate' | 'rejected'; message?: string } | null;

/** A controller as the plugin sees it: what its runtime publishes, and how it answers commands. */
export class FakeController {
  streamId = STREAM_A;
  connection = 1;
  revision = 1;
  contentHash = 'hash';
  outputs: Record<string, boolean> = {};
  inputs: Record<string, boolean> = {};
  /** How the next commands are answered; null: not at all. */
  answer: Acknowledgement = { status: 'accepted' };
  readonly commands: Record<string, unknown>[] = [];
  private sequence = 0;

  private readonly root: string;

  constructor(
    private readonly broker: FakeBroker,
    hardwareId = HARDWARE_ID,
    private readonly serverId = MQTT_SERVER,
  ) {
    this.root = `attraccess/wago/v1/controllers/${hardwareId}`;
  }

  async listen(): Promise<void> {
    await this.broker.subscribe(this.serverId, `${this.root}/commands`, ({ payload }) => {
      const command = JSON.parse(payload.toString());
      this.commands.push(command);
      if (this.answer) void this.send('acknowledgements', { id: command.id, ...this.answer });
    });
  }

  /** `body` wins over the envelope every message has. */
  send(topic: string, body: Record<string, unknown>, options: { retain?: boolean; serverId?: number } = {}) {
    const envelope = { streamId: this.streamId, sequence: ++this.sequence, timestamp: new Date().toISOString() };
    const { serverId = this.serverId, ...rest } = options;
    return this.broker.deliver(serverId, `${this.root}/${topic}`, JSON.stringify({ ...envelope, ...body }), rest);
  }

  state(body: Record<string, unknown> = {}, options: { serverId?: number } = {}) {
    const { connection, revision, contentHash, outputs, inputs } = this;
    const state = { connection, connected: true, revision, contentHash, outputs, inputs };
    return this.send('state', { ...state, ...body }, { retain: true, ...options });
  }

  measure(channelId: string, value: number, body: Record<string, unknown> = {}) {
    return this.send('measurements', { channelId, value, unit: 'milliwatt', kind: 'live', ...body });
  }

  fault(channelId: string, code = 'digital_read_failed', message = 'The input could not be read.') {
    return this.send('faults', { channelId, code, message });
  }

  /** The broker says that this connection of the controller is gone. */
  lastWill({ streamId, connection }: { streamId: string; connection: number } = this) {
    return this.broker.deliver(this.serverId, `${this.root}/last-will`, JSON.stringify({ streamId, connection }));
  }
}
