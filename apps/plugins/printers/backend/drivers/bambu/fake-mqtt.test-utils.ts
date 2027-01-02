// The fake printer's MQTT side: login, one subscription, requests in, reports out.
import type { TLSSocket } from 'node:tls';
import { generate, type Packet, parser } from 'mqtt-packet';
import { type FakeCertificate, FakeListener } from './fake-net.test-utils';

export interface FakeRequest {
  group: string;
  body: Record<string, unknown>;
}

export class FakeMqtt {
  readonly subscriptions: string[] = [];
  /** Passwords that arrived. */
  readonly logins: string[] = [];
  private readonly listener: FakeListener;
  private readonly clients = new Set<TLSSocket>();

  constructor(
    certificate: () => FakeCertificate,
    private readonly serial: string,
    private readonly accessCode: () => string,
    private readonly onRequest: (request: FakeRequest) => void,
  ) {
    this.listener = new FakeListener(certificate, (socket) => this.serve(socket));
  }

  get port(): number {
    return this.listener.port;
  }

  listen(): Promise<void> {
    return this.listener.listen();
  }

  close(): Promise<void> {
    return this.listener.close();
  }

  report(payload: object): void {
    for (const client of this.clients) {
      client.write(
        generate({
          cmd: 'publish',
          topic: `device/${this.serial}/report`,
          payload: JSON.stringify(payload),
          qos: 0,
          dup: false,
          retain: false,
        }),
      );
    }
  }

  /** Something the client's parser stumbles over. */
  garbage(): void {
    for (const client of this.clients) client.write(Buffer.from([0x00, 0x00, 0xf0, 0xff, 0xff, 0xff, 0xff, 0xff]));
  }

  private serve(socket: TLSSocket): void {
    const stream = parser();
    const send = (packet: Packet) => socket.write(generate(packet));
    stream.on('packet', (packet: Packet) => {
      if (packet.cmd === 'connect') {
        const password = packet.password?.toString() ?? '';
        this.logins.push(password);
        const ok = packet.username === 'bblp' && password === this.accessCode();
        send({ cmd: 'connack', returnCode: ok ? 0 : 5, sessionPresent: false });
        if (!ok) socket.end();
      } else if (packet.cmd === 'subscribe') {
        const topics = packet.subscriptions.map((item) => item.topic);
        this.subscriptions.push(...topics);
        // As a real printer: a wildcard ends the session.
        if (topics.some((topic) => /[#+]/.test(topic))) return void socket.destroy();
        if (topics.includes(`device/${this.serial}/report`)) this.clients.add(socket);
        send({ cmd: 'suback', messageId: packet.messageId, granted: topics.map(() => 0) });
      } else if (packet.cmd === 'publish' && packet.topic === `device/${this.serial}/request`) {
        const message = JSON.parse(packet.payload.toString()) as Record<string, Record<string, unknown>>;
        for (const [group, body] of Object.entries(message)) this.onRequest({ group, body });
      } else if (packet.cmd === 'pingreq') send({ cmd: 'pingresp' });
    });
    socket.on('data', (chunk: Buffer) => stream.parse(chunk));
    socket.on('close', () => this.clients.delete(socket));
  }
}
