// A very small implicit-FTPS server: what basic-ftp needs to log in, list, store, fetch and delete.
import { randomBytes } from 'node:crypto';
import type { TLSSocket } from 'node:tls';
import { type FakeCertificate, FakeListener } from './fake-net.test-utils';

export class FakeFtps {
  /** By absolute path. */
  readonly files = new Map<string, Buffer>();
  /** Every `PASS` that arrived, to show that none is sent to a stranger. */
  readonly logins: string[] = [];
  private readonly ticketKeys = randomBytes(48);
  private readonly control: FakeListener;
  private readonly data = new Set<FakeListener>();
  /** A different certificate for the data connections than for the control connection. */
  dataCertificate: FakeCertificate | null = null;

  constructor(
    private readonly certificate: () => FakeCertificate,
    private readonly accessCode: () => string,
  ) {
    this.control = new FakeListener(certificate, (socket) => this.serve(socket), this.ticketKeys);
  }

  get port(): number {
    return this.control.port;
  }

  listen(): Promise<void> {
    return this.control.listen();
  }

  async close(): Promise<void> {
    await this.control.close();
    await Promise.all([...this.data].map((listener) => listener.close()));
    this.data.clear();
  }

  private serve(control: TLSSocket): void {
    const reply = (line: string) => control.write(`${line}\r\n`);
    let transfer: Promise<TLSSocket> | null = null;
    let buffered = '';
    let queue = Promise.resolve();

    const passive = async () => {
      let accept: (socket: TLSSocket) => void = () => undefined;
      transfer = new Promise((resolve) => (accept = resolve));
      const listener = new FakeListener(
        () => this.dataCertificate ?? this.certificate(),
        (socket) => accept(socket),
        this.dataCertificate ? undefined : this.ticketKeys,
      );
      this.data.add(listener);
      await listener.listen();
      reply(`227 Entering Passive Mode (127,0,0,1,${listener.port >> 8},${listener.port & 255})`);
    };
    const send = async (content: Buffer | string) => {
      reply('150 Here it comes');
      const socket = await (transfer as Promise<TLSSocket>);
      socket.end(content);
      reply('226 Done');
    };
    const receive = async (path: string) => {
      reply('150 Go ahead');
      const socket = await (transfer as Promise<TLSSocket>);
      const chunks: Buffer[] = [];
      socket.on('data', (chunk: Buffer) => chunks.push(chunk));
      await new Promise((resolve) => socket.on('end', resolve));
      this.files.set(path, Buffer.concat(chunks));
      reply('226 Stored');
    };

    const handle = async (line: string) => {
      const [command, ...rest] = line.split(' ');
      const argument = rest.join(' ');
      const path = argument.replace(/^-a ?/, '') || '/';
      switch (command) {
        case 'USER':
          return reply('331 Password please');
        case 'PASS':
          this.logins.push(argument);
          return reply(argument === this.accessCode() ? '230 In' : '530 Wrong');
        case 'PASV':
          return passive();
        case 'LIST':
          return send(this.listing(path));
        case 'STOR':
          return receive(argument);
        case 'RETR':
          return this.files.has(argument) ? send(this.files.get(argument) as Buffer) : reply('550 No');
        case 'SIZE':
          return reply(this.files.has(argument) ? `213 ${this.files.get(argument)?.length}` : '550 No');
        case 'DELE':
          return reply(this.files.delete(argument) ? '250 Gone' : '550 No');
        case 'TYPE':
        case 'PBSZ':
        case 'PROT':
        case 'STRU':
        case 'OPTS':
          return reply('200 Fine');
        case 'QUIT':
          return reply('221 Bye');
        default:
          return reply('502 Not here');
      }
    };

    control.setEncoding('utf8');
    control.on('data', (chunk: string) => {
      buffered += chunk;
      const lines = buffered.split('\r\n');
      buffered = lines.pop() as string;
      for (const line of lines) queue = queue.then(() => handle(line)).then(() => undefined);
    });
    reply('220 Fake printer');
  }

  private listing(folder: string): string {
    const prefix = folder.endsWith('/') ? folder : `${folder}/`;
    return [...this.files]
      .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
      .map(
        ([path, content]) =>
          `-rw-r--r--    1 ftp      ftp      ${content.length} Jan 01 12:00 ${path.slice(prefix.length)}\r\n`,
      )
      .join('');
  }
}
