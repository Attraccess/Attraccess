import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SmtpFailureCode } from '@attraccess/application-models';
import supertest from 'supertest';
import { SmtpServiceType } from './dto/smtp-settings.dto';
import { FirstTimeSetupMailService } from './first-time-setup-mail.service';
import { SettingsAdministrationService } from './settings-administration.service';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';
import { SettingsStoreService } from './settings-store.service';
import { SMTP_CHECK_TIMEOUT_MS, SmtpSettingsService } from './smtp-settings.service';

const SETUP = '/settings/first-time-setup';
const TEST = `${SETUP}/test-email`;
const HOUR_MS = 3_600_000;
const LIMIT_REACHED = { statusCode: 429, message: 'TooManyAuthAttempts', retryAfterSeconds: expect.any(Number) };

/** A mail server that takes what it is sent; `answers` replaces the answer to commands that start with the key. */
class FakeMailServer {
  readonly mails: string[] = [];
  connections = 0;
  answers: Record<string, string> = {};
  /** Called when a mail arrives, before it is accepted. */
  onMail: () => Promise<void> = async () => undefined;
  onCommand: (line: string) => void = () => undefined;
  private server!: Server;
  private readonly sockets = new Set<Socket>();

  async start(): Promise<number> {
    this.server = createServer((socket) => this.serve(socket));
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return (this.server.address() as AddressInfo).port;
  }

  async stop(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  /** Resolves when no client is connected any more. */
  async allClosed(): Promise<void> {
    await Promise.all([...this.sockets].map((socket) => new Promise<void>((resolve) => socket.on('close', resolve))));
  }

  private serve(socket: Socket): void {
    this.connections += 1;
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    socket.on('error', () => undefined);
    socket.write('220 fake\r\n');
    let body: string | null = null;
    let pending = '';
    socket.on('data', (chunk) => {
      pending += chunk.toString();
      for (let end = pending.indexOf('\r\n'); end >= 0; end = pending.indexOf('\r\n')) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        if (body === null) {
          this.onCommand(line);
          const key = Object.keys(this.answers).find((command) => line.startsWith(command));
          if (key) socket.write(`${this.answers[key]}\r\n`);
          else if (line.startsWith('EHLO')) socket.write('250-fake\r\n250 AUTH PLAIN\r\n');
          else if (line.startsWith('AUTH')) socket.write('235 ok\r\n');
          else if (line === 'DATA') {
            body = '';
            socket.write('354 go on\r\n');
          } else socket.write('250 ok\r\n');
        } else if (line === '.') {
          this.mails.push(body);
          body = null;
          void this.onMail().then(() => socket.write('250 accepted\r\n'));
        } else body += `${line}\n`;
      }
    });
  }
}

describe('the test email of the first-time setup, over HTTP', () => {
  let app: INestApplication;
  let port: number;
  let now: number;
  let mailServer: FakeMailServer;
  let smtpSettings: SmtpSettingsService;
  const isFirstTimeSetupAvailable = jest.fn();
  const updateSystemSettings = jest.fn();
  const store = {
    getPlainSetting: jest.fn(),
    getSecretSetting: jest.fn(),
    setPlainSetting: jest.fn(),
    setSecretSetting: jest.fn(),
  };

  beforeEach(async () => {
    now = 1_800_000_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    isFirstTimeSetupAvailable.mockResolvedValue(true);
    updateSystemSettings.mockResolvedValue({});
    store.getPlainSetting.mockResolvedValue(null);
    store.getSecretSetting.mockResolvedValue({ value: null, configured: false });
    mailServer = new FakeMailServer();
    port = await mailServer.start();
    const moduleRef = await Test.createTestingModule({
      controllers: [SettingsController],
      providers: [
        FirstTimeSetupMailService,
        SmtpSettingsService,
        { provide: SettingsStoreService, useValue: store },
        { provide: SettingsAdministrationService, useValue: {} },
        { provide: SettingsService, useValue: { isFirstTimeSetupAvailable, updateSystemSettings } },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }),
    );
    await app.init();
    smtpSettings = app.get(SmtpSettingsService);
  });

  afterEach(async () => {
    await app.close();
    await mailServer.stop();
    jest.restoreAllMocks();
    jest.resetAllMocks();
  });

  const smtp = (overrides: object = {}) => ({
    service: SmtpServiceType.SMTP,
    host: '127.0.0.1',
    port,
    secure: false,
    from: 'attraccess@space.example',
    ...overrides,
  });
  const send = (overrides: object = {}, settings: object = {}) =>
    supertest(app.getHttpServer())
      .post(TEST)
      .send({ smtp: smtp(settings), recipient: 'admin@space.example', language: 'en', ...overrides });
  const save = (body: object) => supertest(app.getHttpServer()).post(SETUP).send(body);

  it.each([
    ['en', 'Attraccess test email', 'This is a test email'],
    ['de', 'Attraccess Test-E-Mail', 'Dies ist eine Test-E-Mail'],
  ])('sends one mail in the language of the wizard (%s) and stores nothing', async (language, subject, text) => {
    await send({ language }).expect(204);
    expect(mailServer.mails).toHaveLength(1);
    expect(mailServer.mails[0]).toMatch(/^To: admin@space\.example$/m);
    expect(mailServer.mails[0]).toContain(`Subject: ${subject}`);
    expect(mailServer.mails[0]).toContain(text);
    expect(store.setPlainSetting).not.toHaveBeenCalled();
    expect(store.setSecretSetting).not.toHaveBeenCalled();
  });

  it('refuses once an account exists, without a connection', async () => {
    isFirstTimeSetupAvailable.mockResolvedValue(false);
    const { body } = await send().expect(403);
    expect(body.message).toBe('First-time setup is no longer available');
    expect(mailServer.connections).toBe(0);
  });

  it.each([
    'a@space.example, b@space.example',
    'a@space.example;b@space.example',
    '"a@space.example, b"@space.example',
    'Name <a@space.example>',
    ['a@space.example', 'b@space.example'],
    '',
    undefined,
  ])('refuses the recipient %p', async (recipient) => {
    await send({ recipient }).expect(400);
    expect(mailServer.connections).toBe(0);
  });

  it('refuses another language and missing mail settings', async () => {
    await send({ language: 'fr' }).expect(400);
    await send({ smtp: undefined }).expect(400);
    await send({ smtp: [] }).expect(400);
    await save({ smtp: [] }).expect(400);
    await send({}, { host: '' }).expect(400);
    expect(mailServer.connections).toBe(0);
  });

  it.each([
    [SmtpFailureCode.LoginRefused, { 'AUTH PLAIN': '535 secret server answer' }],
    [SmtpFailureCode.SenderRefused, { 'MAIL FROM': '550 secret server answer' }],
    [SmtpFailureCode.RecipientRefused, { 'RCPT TO': '550 secret server answer' }],
    [SmtpFailureCode.Other, { DATA: '554 secret server answer' }],
  ])('answers %s without the words of the server or the password', async (code, answers) => {
    mailServer.answers = answers;
    const { body, text } = await send({}, { user: 'me', pass: 'my-password' });
    expect(body).toMatchObject({ statusCode: 400, code });
    expect(text).not.toMatch(/secret server answer|my-password/);
  });

  it('tells a refused connection from TLS that the server does not speak', async () => {
    expect((await send({}, { secure: true }).expect(400)).body.code).toBe(SmtpFailureCode.Tls);
    await mailServer.stop();
    expect((await send().expect(400)).body.code).toBe(SmtpFailureCode.ConnectionRefused);
    port = await mailServer.start();
  });

  const storeSignIn = (host: string) => {
    const stored: Record<string, string> = { service: SmtpServiceType.SMTP, host, user: 'me' };
    store.getPlainSetting.mockImplementation(async (_parent: string, key: string) => stored[key] ?? null);
    store.getSecretSetting.mockResolvedValue({ value: 'stored', configured: true });
  };

  it('uses the stored password when none is given, like saving does', async () => {
    storeSignIn('127.0.0.1');
    const answered = jest.spyOn(mailServer, 'onMail');
    mailServer.answers = { [`AUTH PLAIN ${Buffer.from('\0me\0stored').toString('base64')}`]: '235 ok', AUTH: '535 no' };
    await send({}, { user: 'me' }).expect(204);
    expect(answered).toHaveBeenCalledTimes(1);
  });

  it('sends and stores no stored sign-in for another host', async () => {
    storeSignIn('mail.space.example');
    const commands = jest.spyOn(mailServer, 'onCommand');
    await send().expect(204);
    expect(commands).toHaveBeenCalledWith(expect.stringContaining('MAIL FROM'));
    expect(commands).not.toHaveBeenCalledWith(expect.stringContaining('AUTH'));
    await save({ smtp: smtp() }).expect(201);
    expect(updateSystemSettings.mock.calls[0][0].smtp).toMatchObject({ user: null, pass: null });
  });

  it('stores no mail settings when the administrator was created while they were checked', async () => {
    updateSystemSettings.mockImplementation((body, beforeStore) => smtpSettings.updateSettings(body.smtp, beforeStore));
    mailServer.onMail = async () => void isFirstTimeSetupAvailable.mockResolvedValue(false);
    await save({ smtp: smtp() }).expect(403);
    expect(mailServer.mails).toHaveLength(1);
    expect(store.setPlainSetting).not.toHaveBeenCalled();
  });

  it.each([
    ['says nothing after the message', { onMail: () => new Promise<void>(() => undefined) }],
    ['never ends its greeting', { answers: { EHLO: '250-still here' } }],
  ])('gives up on a server that %s, closes the connection and allows the next test', async (_case, behaviour) => {
    const timeout = jest.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const abort = new AbortController();
      setTimeout(() => abort.abort(), 200);
      return abort.signal;
    });
    Object.assign(mailServer, behaviour);
    expect((await send().expect(400)).body.code).toBe(SmtpFailureCode.Timeout);
    expect(timeout).toHaveBeenCalledWith(SMTP_CHECK_TIMEOUT_MS);
    expect(SMTP_CHECK_TIMEOUT_MS).toBeLessThan(30_000);
    await mailServer.allClosed();
    Object.assign(mailServer, { answers: {}, onMail: async () => undefined });
    await send().expect(204);
  });

  it('runs one test at a time', async () => {
    let second: supertest.Response | undefined;
    mailServer.onMail = async () => {
      second = await send({ recipient: 'other@space.example' });
    };
    await send().expect(204);
    expect(second?.status).toBe(429);
    expect(second?.body).toEqual(LIMIT_REACHED);
    mailServer.onMail = async () => undefined;
    await send().expect(204);
  });

  it('allows 5 tests per recipient and 20 in all per hour, failed ones too, and keeps saving possible', async () => {
    mailServer.answers = { 'MAIL FROM': '550 no' };
    for (let i = 0; i < 5; i += 1) await send().expect(400);
    const refused = await send({ recipient: 'ADMIN@space.example' }).expect(429);
    expect(refused.body).toEqual(LIMIT_REACHED);
    expect(refused.headers['retry-after']).toBe(String(HOUR_MS / 1000));
    for (let i = 0; i < 15; i += 1) await send({ recipient: `person${i % 4}@space.example` }).expect(400);
    const { connections } = mailServer;
    await send({ recipient: 'new@space.example' }).expect(429);
    expect(mailServer.connections).toBe(connections);

    await save({ smtp: smtp() }).expect(201);
    now += HOUR_MS;
    await send().expect(400);
  });

  it('allows 30 saves with mail settings per hour and does not count other saves', async () => {
    for (let i = 0; i < 30; i += 1) await save({ smtp: smtp() }).expect(201);
    const refused = await save({ smtp: smtp() }).expect(429);
    expect(refused.body).toEqual(LIMIT_REACHED);
    expect(refused.headers['retry-after']).toBe(String(HOUR_MS / 1000));
    expect(updateSystemSettings).toHaveBeenCalledTimes(30);
    await save({ app: { url: 'https://space.example' } }).expect(201);
    await send().expect(204);
  });
});
