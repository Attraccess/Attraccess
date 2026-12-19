import { INestApplication } from '@nestjs/common';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { createWsAdapter } from '../../common/text-frame-ws-adapter';
import { Test } from '@nestjs/testing';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { WebSocket } from 'ws';
import { LicenseService } from '../../license/license.service';
import { AttractapService } from '../attractap.service';
import { AttractapAuthHandler } from '../websockets/handlers/auth/auth.handler';
import { CARD_CONVERSATION_LIMITS } from '../websockets/card-conversation.service';
import { ResourceListService } from '../websockets/handlers/resource-list/resource-list.service';
import { AttractapFirmwareService } from '../firmware.service';
import { AttractapGateway } from '../websockets/websocket.gateway';
import { gatewayProviders } from '../websockets/websocket.gateway.attractap-gateway.test-fixture';
import { WebsocketService } from '../websockets/websocket.service';
import { AttractapEvent, AttractapEventType, AuthenticatedWebSocket } from '../websockets/websocket.types';
import { CredentialRegistryService } from './credential-registry.service';
import { HandshakeLimiter } from './handshake-limiter';
import { InstallationIdentityService } from './installation-identity.service';
import { CREDENTIAL_CHANGED_EVENT, PairingService } from './pairing.service';
import { ReaderControlService } from './reader-control.service';
import { ConversionSessionRegistry } from '../secure-conversion/conversion-session-registry';
import type { ConversionProtocolService } from '../secure-conversion/conversion-protocol.service';
import { EmulatedConversionDevice } from './testing/emulated-conversion';
import { ReaderSessionService } from './reader-session.service';
import type { EfuseReportService } from './efuse-report.service';
import { FrameType, SESSION_SUBPROTOCOL } from './session-framing';
import { SessionMetrics } from './session-metrics';
import { EmulatedReader } from './testing/emulated-reader';
import { TestInstallation, createTestInstallation, createTestReader } from './testing/test-pki';

describe('reader session through the real gateway', () => {
  // Real TLS handshakes; under coverage and a busy machine the first one can take several seconds.
  jest.setTimeout(30_000);
  let app: INestApplication;
  let gateway: AttractapGateway;
  let url: string;
  let installation: TestInstallation;
  const active = new Set<string>();
  const readers: EmulatedReader[] = [];
  const grants = new Map<string, { readerId: number; certificatePem: string; expiresAt: number }>();
  /** 0: the registry answers from its cache; otherwise it reads the database first. */
  let registryReadMs = 0;
  const recordCertificate = jest.fn(async () => undefined);
  // The eFuse report check has its own specs; here only the wiring of the control channel counts.
  const efuse = { handle: jest.fn(async () => 'recorded') } as unknown as EfuseReportService;
  // The conversion has its own specs (secure-conversion/*.spec.ts); here only the session wiring counts.
  const conversionRegistry = new ConversionSessionRegistry();
  const conversionProtocol = {
    handle: jest.fn(async () => undefined),
    onSessionClosed: jest.fn(async () => undefined),
    onEfuseReportChecked: jest.fn(async () => undefined),
  } as unknown as ConversionProtocolService;
  const issueReaderCertificate = jest.fn(async () => ({
    pem: 'RENEWED-CERT-PEM',
    serial: '0b',
    notAfter: new Date(Date.now() + 365 * 24 * 3600_000),
  }));

  beforeAll(async () => {
    installation = await createTestInstallation('inst-gw');
    const attractapService = {
      updateLastReaderConnection: jest.fn().mockResolvedValue(undefined),
      recordReaderBuild: jest.fn().mockResolvedValue(undefined),
      updateReaderFirmware: jest.fn().mockResolvedValue(undefined),
      findReaderById: jest.fn(async (id: number) => ({
        id,
        name: `reader-${id}`,
        pairingState: 'paired',
        resources: [],
      })),
    };
    const security = [
      { provide: HandshakeLimiter, useFactory: () => new HandshakeLimiter() },
      {
        provide: InstallationIdentityService,
        useValue: {
          getServerTlsMaterial: async () => ({
            certificateChainPem: installation.server.certificateChainPem,
            privateKeyPem: installation.server.privateKeyPem,
          }),
          getCaCertificatePem: async () => installation.caPem,
          getInstallationId: async () => installation.installationId,
          issueReaderCertificate,
        },
      },
      {
        provide: CredentialRegistryService,
        useValue: {
          isActive: async (id: number, fp: string) => {
            if (registryReadMs > 0) await new Promise((r) => setTimeout(r, registryReadMs));
            return active.has(`${id}:${fp}`);
          },
          recordCertificate,
        },
      },
      {
        provide: PairingService,
        useValue: {
          handleConnection: jest.fn(),
          resolveBootstrap: async (peer: { spkiFingerprint: string }) => grants.get(peer.spkiFingerprint) ?? null,
          forgetGrant: jest.fn(),
        },
      },
      {
        provide: SessionMetrics,
        useValue: { activeSessions: { inc: jest.fn(), dec: jest.fn() }, handshakeFailures: { inc: jest.fn() } },
      },
      {
        provide: ReaderControlService,
        useFactory: () => new ReaderControlService(efuse, conversionRegistry, conversionProtocol),
      },
      ReaderSessionService,
    ];
    const module = await Test.createTestingModule({
      imports: [EventEmitterModule.forRoot()],
      providers: (
        gatewayProviders(
          attractapService,
          { verifyLicense: jest.fn().mockResolvedValue(undefined) } as unknown as LicenseService,
          security,
        ) as Array<{ provide?: { name?: string } }>
      ).map((provider) =>
        provider.provide?.name === 'SupervisionService'
          ? { ...provider, useValue: { setReaderArmer: jest.fn() } }
          : provider,
      ) as never,
    }).compile();
    app = module.createNestApplication();
    app.useWebSocketAdapter(createWsAdapter(app));
    await app.listen(0, '127.0.0.1');
    gateway = app.get(AttractapGateway);
    url = `ws://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/attractap/websocket`;
    void LicenseService;
    void AttractapService;
  }, 30_000);

  afterEach(() => {
    readers.splice(0).forEach((r) => r.close());
    registryReadMs = 0;
  });
  afterAll(async () => app.close());

  async function connectPaired(readerId: number, options: Parameters<typeof createTestReader>[2] = {}) {
    const identity = await createTestReader(installation, readerId, options);
    active.add(`${readerId}:${identity.fingerprint}`);
    const reader = new EmulatedReader({ url, identity });
    readers.push(reader);
    await reader.connect();
    return { reader, identity };
  }

  const json = (frame: { payload: Buffer }) => JSON.parse(frame.payload.toString());

  /** A paired reader that is signed in, and the server's socket for it. */
  async function signedIn(readerId: number) {
    // The fixture's resource services are bare; an empty list keeps the sign-in from failing.
    jest.spyOn(app.get(ResourceListService), 'sendResourceListToSocket').mockResolvedValueOnce(undefined);
    const { reader } = await connectPaired(readerId);
    await reader.nextFrame((f) => f.type === FrameType.JSON && json(f).data?.type === 'READER_AUTHENTICATED');
    reader.send(FrameType.JSON, JSON.stringify({ event: 'EVENT', data: { type: 'ACK_READER_AUTHENTICATED' } }));
    const socket = [...app.get(WebsocketService).sockets.values()].find((s) => s.readerId === readerId);
    if (!socket) throw new Error(`reader ${readerId} is not registered`);
    return { reader, socket: socket as AuthenticatedWebSocket };
  }

  it('signs a paired reader in from its certificate and routes messages through the normal handlers', async () => {
    const { reader } = await connectPaired(5);

    const hello = await reader.nextFrame((f) => f.type === FrameType.CONTROL);
    expect(JSON.parse(hello.payload.toString())).toMatchObject({ t: 'session.hello', installationId: 'inst-gw' });

    const authenticated = await reader.nextFrame((f) => f.type === FrameType.JSON);
    expect(json(authenticated).data).toMatchObject({ type: 'READER_AUTHENTICATED' });
    reader.send(FrameType.JSON, JSON.stringify({ event: 'EVENT', data: { type: 'ACK_READER_AUTHENTICATED' } }));

    // A heartbeat goes through the real @SubscribeMessage handler and its reply comes back encrypted.
    reader.send(FrameType.HEARTBEAT, Buffer.alloc(0));
    const reply = await reader.nextFrame((f) => f.type === FrameType.JSON && json(f).event === 'HEARTBEAT');
    expect(json(reply).event).toBe('HEARTBEAT');
  });

  it.each(['READER_AUTHENTICATE', 'READER_REGISTER'])('closes the session on %s inside it', async (type) => {
    const { reader } = await connectPaired(type === 'READER_REGISTER' ? 16 : 6);
    await reader.nextFrame((f) => f.type === FrameType.JSON);
    reader.send(FrameType.JSON, JSON.stringify({ event: 'EVENT', data: { type, payload: { id: 6, token: 'x' } } }));
    await reader.closed;
  });

  it('never dispatches a JSON event injected as a raw binary frame into a session', async () => {
    const { reader } = await connectPaired(14);
    await reader.nextFrame((f) => f.type === FrameType.JSON);
    await new Promise((r) => setTimeout(r, 100));
    const handled = jest.spyOn(gateway as unknown as { clientWasActive: () => Promise<void> }, 'clientWasActive');
    try {
      // What an attacker on a plain ws:// path could add next to the TLS bytes.
      (reader.ws as WebSocket).send(Buffer.from(JSON.stringify({ event: 'HEARTBEAT', data: {} })), { binary: true });
      await reader.closed;
      await new Promise((r) => setTimeout(r, 100));
      expect(handled).not.toHaveBeenCalled();
    } finally {
      handled.mockRestore();
    }
  });

  it('closes a session on a plain text frame before any handler runs', async () => {
    const { reader } = await connectPaired(15);
    await reader.nextFrame((f) => f.type === FrameType.JSON);
    await new Promise((r) => setTimeout(r, 100));
    const handled = jest.spyOn(gateway as unknown as { clientWasActive: () => Promise<void> }, 'clientWasActive');
    try {
      (reader.ws as WebSocket).send(JSON.stringify({ event: 'HEARTBEAT', data: {} }));
      await reader.closed;
      await new Promise((r) => setTimeout(r, 100));
      expect(handled).not.toHaveBeenCalled();
    } finally {
      handled.mockRestore();
    }
  });

  it('ends the live session within a second when the credential is revoked', async () => {
    const { reader, identity } = await connectPaired(7);
    await reader.nextFrame((f) => f.type === FrameType.JSON);
    const started = Date.now();
    active.clear(); // what the registry reports once the credential is revoked
    // What PairingService.revoke emits; the gateway listens for it.
    app.get(EventEmitter2).emit(CREDENTIAL_CHANGED_EVENT, 7);
    await reader.closed;
    expect(Date.now() - started).toBeLessThan(1000);

    // Further handshakes with the revoked credential are refused.
    const again = new EmulatedReader({ url, identity });
    readers.push(again);
    await again.connect().catch(() => undefined);
    await again.closed;
    expect(again.frames.filter((f) => f.type === FrameType.JSON)).toHaveLength(0);
  });

  // ATT-1426: a reader that restarts (crash, power cut) never closes its connection; the server keeps it open.
  it('drops the older connection of a reader that signs in again, so its armed enrollment does not keep it busy', async () => {
    const cards = gateway['cardHandler'] as unknown as {
      armEnrollmentLocally(payload: Record<string, unknown>): Promise<boolean>;
    };
    const enrollment = {
      readerId: 22,
      userId: 3,
      auditPrincipal: { userId: 3, authenticationMethod: 'session' },
      username: 'bob',
      displayName: 'Bob',
    };
    const arm = async ({ reader, socket }: Awaited<ReturnType<typeof signedIn>>) => {
      socket.state.cardRelay = true;
      const armed = cards.armEnrollmentLocally(enrollment);
      armed.catch(() => undefined);
      const request = await Promise.race([
        armed.then(() => null),
        reader.nextFrame(
          (f) => f.type === FrameType.JSON && json(f).data?.type === 'ENROLL_NEW_CARD_GET_AVAILABLE_KEY_NO',
        ),
      ]);
      // Like the firmware: an ACK echoes the messageId of the message it acknowledges.
      const ack = {
        type: 'ACK_ENROLL_NEW_CARD_GET_AVAILABLE_KEY_NO',
        messageId: request && json(request).data.messageId,
      };
      reader.send(FrameType.JSON, JSON.stringify({ event: 'EVENT', data: ack }));
      return armed;
    };
    const before = await signedIn(22);
    await expect(arm(before)).resolves.toBe(true);

    // The reader restarts and signs in again. The old connection stays silent and open on its side.
    const after = await signedIn(22);

    expect(before.socket.state.enrollment).toBeNull();
    await expect(arm(after)).resolves.toBe(true);
    await before.reader.closed;
    const open = [...app.get(WebsocketService).sockets.values()].filter((socket) => socket.readerId === 22);
    expect(open).toEqual([after.socket]);
  });

  it('keeps the newer connection when the handshake of an older one finishes last', async () => {
    let release = () => undefined as void;
    let held = () => undefined as void;
    const holding = new Promise<void>((resolve) => (held = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    jest.spyOn(app.get(CredentialRegistryService), 'isActive').mockImplementationOnce(async () => {
      held();
      await gate;
      return true;
    });
    const older = await connectPaired(23);
    await holding;
    const newer = await signedIn(23);

    release();
    await older.reader.closed;

    const open = [...app.get(WebsocketService).sockets.values()].filter((socket) => socket.readerId === 23);
    expect(open).toEqual([newer.socket]);
  });

  it('ends a card conversation and the verified user as soon as the credential changes', async () => {
    const { reader, socket } = await signedIn(20);
    socket.state.verifiedUserId = 3;
    socket.state.verifiedCardUid = '04aabbccddee80';
    const conversations = gateway['cardConversations'];
    const conversation = conversations.run(socket, 'tap', { uid: '04aabbccddee80', detectionId: 1 }, (channel) =>
      channel.exchange(Buffer.from([0x90, 0x60, 0, 0, 0])),
    );
    // The APDU went out through the session; the card's answer is still pending.
    await reader.nextFrame((f) => f.type === FrameType.JSON && json(f).data?.type === 'CARD_APDU');

    active.clear();
    app.get(EventEmitter2).emit(CREDENTIAL_CHANGED_EVENT, 20);

    // Before the socket's close event: nothing of the old login is left.
    expect(socket.state.verifiedUserId).toBeNull();
    expect(socket.state.verifiedCardUid).toBeNull();
    // Nothing can be routed to the dying connection either.
    expect(app.get(WebsocketService).sockets.has(socket.id)).toBe(false);
    expect(await conversation).toEqual({ ok: false, reason: 'READER_UNREACHABLE' });
    expect(conversations.activeConversations).toBe(0);
    await reader.closed;
  });

  it("applies the send limits to the session's own queue, which the WebSocket does not see", async () => {
    const { reader, socket } = await signedIn(21);
    const big = () => new AttractapEvent(AttractapEventType.CARD_APDU, { apdu: 'aa'.repeat(4000) });
    const conversations = gateway['cardConversations'];
    let busyWhileAccepted = false;
    let refused = false;
    // Synchronous: nothing can drain meanwhile, so everything stays queued inside TLS.
    for (let i = 0; i < 32 && !refused; i++) {
      refused = !socket.sendRaw(big());
      if (!refused && conversations.isBusy(socket)) busyWhileAccepted = true;
    }
    expect(socket.bufferedAmount).toBeLessThan(CARD_CONVERSATION_LIMITS.maxBufferedBytes);
    // BUSY comes first, then the full queue refuses the frame (the sender sees it) and cuts the reader off.
    expect(busyWhileAccepted).toBe(true);
    expect(refused).toBe(true);
    await reader.closed;
  });

  it.each([
    ['answered from the cache', 0],
    ['read from the database', 50],
  ])('tells a reader whose credential is not active, with the registry %s', async (_name, readMs) => {
    registryReadMs = readMs;
    const identity = await createTestReader(installation, 8); // never registered as active
    const reader = new EmulatedReader({ url, identity });
    readers.push(reader);
    await reader.connect().catch(() => undefined);
    await reader.closed;
    // Nothing of the application reached it, but the reason did, inside TLS.
    expect(reader.frames.filter((f) => f.type !== FrameType.CONTROL)).toHaveLength(0);
    expect(reader.frames.map((f) => json(f))).toEqual([{ t: 'session.rejected', reason: 'inactive-credential' }]);
  });

  it('renews a reader certificate that expires soon and records it', async () => {
    // The sign-in itself is covered above; here it just succeeds so the renewal check runs next.
    const signIn = jest.spyOn(app.get(AttractapAuthHandler), 'authenticateSessionReader').mockResolvedValueOnce(true);
    const { reader, identity } = await connectPaired(18, { validityMs: 30 * 24 * 3600_000 });
    const renew = await reader.nextFrame((f) => f.type === FrameType.CONTROL && json(f).t === 'cert.renew', 5000);
    expect(json(renew)).toEqual({ t: 'cert.renew', certificate: 'RENEWED-CERT-PEM' });
    expect(issueReaderCertificate).toHaveBeenCalledWith(18, expect.any(Buffer));
    expect(recordCertificate).toHaveBeenCalledWith(18, identity.fingerprint, expect.objectContaining({ serial: '0b' }));
    signIn.mockRestore();
  });

  it('hands a freshly paired reader its certificate in a bootstrap session', async () => {
    const identity = await createTestReader(installation, 9);
    grants.set(identity.fingerprint, { readerId: 9, certificatePem: 'CERT-PEM', expiresAt: Date.now() + 60_000 });
    // The bootstrap reader presents a certificate the CA did not issue; here: one from another installation.
    const stranger = await createTestInstallation('other');
    const bootstrapIdentity = await createTestReader(stranger, 9);
    grants.set(bootstrapIdentity.fingerprint, {
      readerId: 9,
      certificatePem: 'CERT-PEM',
      expiresAt: Date.now() + 60_000,
    });
    const reader = new EmulatedReader({
      url,
      identity: {
        ...bootstrapIdentity,
        caCertificatePem: installation.caPem,
        installationId: installation.installationId,
      },
    });
    readers.push(reader);
    await reader.connect();
    const control = await reader.nextFrame((f) => f.type === FrameType.CONTROL);
    expect(JSON.parse(control.payload.toString())).toMatchObject({
      t: 'pairing.complete',
      readerId: 9,
      certificate: 'CERT-PEM',
    });
    // The grant is single-use.
    grants.delete(bootstrapIdentity.fingerprint);
  });

  it('neither renews nor tells a reader whose expired certificate still belongs to its active credential', async () => {
    const expired = await createTestReader(installation, 17, {
      validityMs: 1000,
      now: new Date(Date.now() - 3600_000),
    });
    active.add(`17:${expired.fingerprint}`); // the clock may be wrong: the reader must keep its pairing
    grants.set(expired.fingerprint, { readerId: 17, certificatePem: 'CERT-PEM', expiresAt: Date.now() + 60_000 });
    const reader = new EmulatedReader({ url, identity: expired });
    readers.push(reader);
    await reader.connect().catch(() => undefined);
    await reader.closed;
    expect(reader.frames).toHaveLength(0);
  });

  it('tells a reader with an expired certificate whose credential was revoked or replaced', async () => {
    const expired = await createTestReader(installation, 19, {
      validityMs: 1000,
      now: new Date(Date.now() - 3600_000),
    });
    // Not active: what the registry reports once the credential is revoked or replaced.
    const reader = new EmulatedReader({ url, identity: expired });
    readers.push(reader);
    await reader.connect().catch(() => undefined);
    await reader.closed;
    expect(reader.frames.map((f) => json(f))).toEqual([{ t: 'session.rejected', reason: 'inactive-credential' }]);
  });

  it('refuses unknown subprotocol versions at upgrade', async () => {
    const statusOf = (socket: WebSocket) =>
      new Promise<number>((resolve) => {
        socket.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
        socket.on('open', () => resolve(101));
        socket.on('error', () => undefined);
      });
    expect(await statusOf(new WebSocket(url, ['attractap-session.v2']))).toBe(400);
    expect(SESSION_SUBPROTOCOL).toBe('attractap-session.v1');
  });

  it('lets an old reader with token sign-in in only to update its firmware', async () => {
    // A token reader offers no subprotocol. It speaks the old JSON protocol in text frames.
    const socket = new WebSocket(url);
    const received: Array<{ event: string; data?: { type: string; payload: Record<string, unknown> } }> = [];
    const next = () =>
      new Promise<(typeof received)[number]>((resolve) => {
        const check = () => {
          const message = received.shift();
          if (message) resolve(message);
          else setTimeout(check, 10);
        };
        check();
      });
    socket.on('message', (data, isBinary) => {
      if (!isBinary) received.push(JSON.parse(String(data)));
    });
    const sendEvent = (type: string, payload: unknown) =>
      socket.send(JSON.stringify({ event: 'EVENT', data: { type, payload } }));

    expect((await next()).data?.type).toBe('READER_REQUEST_AUTHENTICATION');
    sendEvent('READER_AUTHENTICATE', { id: 3, token: 'tok-any' });
    const authenticated = await next();
    expect(authenticated.data?.type).toBe('READER_AUTHENTICATED');
    expect(authenticated.data?.payload).toMatchObject({ name: 'Firmware update' });

    // Nothing but the update: a tap or a heartbeat creates no reader and reaches no handler.
    sendEvent('CARD_DETECTED', { uid: '04aabbccdd', detectionId: 1 });
    socket.send(JSON.stringify({ event: 'HEARTBEAT' }));
    expect((await next()).event).toBe('HEARTBEAT');
    expect(received).toEqual([]);
    expect(app.get(WebsocketService).sockets.size).toBe(0);

    const closed = new Promise((resolve) => socket.on('close', resolve));
    socket.close();
    await closed;
  });

  // Readers before 2.29.4 acknowledge READER_AUTHENTICATED and READER_FIRMWARE_UPDATE_REQUIRED without a messageId.
  // Their update to new firmware must keep working: neither message may be resent while the image is transferred.
  it('updates a reader whose firmware acknowledges without messageIds, offering the update once', async () => {
    const assets = mkdtempSync(join(tmpdir(), 'attractap-ota-'));
    const image = randomBytes(4096 * 3 + 123);
    writeFileSync(join(assets, 'new.bin'), image);
    const previousAssets = process.env.ATTRACTAP_FIRMWARE_ASSETS_DIR;
    process.env.ATTRACTAP_FIRMWARE_ASSETS_DIR = assets;
    const firmwareService = app.get(AttractapFirmwareService) as unknown as Record<string, unknown>;
    firmwareService.getFirmwareDefinition = jest.fn(async () => ({
      name: 'attractap-touch',
      variant: 'v2',
      version: '2.29.4',
      filename: 'new.bin',
    }));
    const resourceList = jest
      .spyOn(app.get(ResourceListService), 'sendResourceListToSocket')
      .mockResolvedValue(undefined);
    const ofType = (type: string) => (f: { type: FrameType; payload: Buffer }) =>
      f.type === FrameType.JSON && json(f).data?.type === type;
    const idLessAck = (type: string) =>
      reader.send(FrameType.JSON, JSON.stringify({ event: 'EVENT', data: { type: `ACK_${type}` } }));
    const { reader } = await connectPaired(31);
    try {
      await reader.nextFrame(ofType('READER_AUTHENTICATED'));
      idLessAck('READER_AUTHENTICATED');
      const socket = [...app.get(WebsocketService).sockets.values()].find((s) => s.readerId === 31);
      reader.send(
        FrameType.JSON,
        JSON.stringify({
          event: 'EVENT',
          data: {
            type: 'READER_FIRMWARE_INFO',
            payload: { name: 'attractap-touch', variant: 'v2', version: '2.29.2', capabilities: {} },
          },
        }),
      );
      await reader.nextFrame(ofType('READER_FIRMWARE_UPDATE_REQUIRED'));
      idLessAck('READER_FIRMWARE_UPDATE_REQUIRED');
      const ota = socket?.state.ota;
      expect(ota).toBeTruthy();

      const received: Buffer[] = [];
      for (let offset = 0; offset < image.length; offset += 4096) {
        reader.send(
          FrameType.JSON,
          JSON.stringify({
            event: 'EVENT',
            data: { type: 'FIRMWARE_REQUEST_CHUNK', payload: { offset, length: 4096 } },
          }),
        );
        received.push((await reader.nextFrame((f) => f.type === FrameType.BINARY)).payload);
      }
      // Longer than the server waits for an ACK (4 s): an unmatched id-less ACK would have been resent by now.
      await new Promise((resolve) => setTimeout(resolve, 4_500));

      expect(Buffer.concat(received).equals(image)).toBe(true);
      expect(socket?.state.ota).toBe(ota);
      // Nothing was resent: not the sign-in (which would make the reader report its firmware again), not the offer.
      expect(reader.frames.filter(ofType('READER_AUTHENTICATED'))).toHaveLength(0);
      expect(reader.frames.filter(ofType('READER_FIRMWARE_UPDATE_REQUIRED'))).toHaveLength(0);
    } finally {
      resourceList.mockRestore();
      delete firmwareService.getFirmwareDefinition;
      if (previousAssets === undefined) delete process.env.ATTRACTAP_FIRMWARE_ASSETS_DIR;
      else process.env.ATTRACTAP_FIRMWARE_ASSETS_DIR = previousAssets;
      rmSync(assets, { recursive: true, force: true });
    }
  });

  describe('the reader control channel', () => {
    const control = (reader: EmulatedReader, message: unknown) =>
      reader.send(FrameType.CONTROL, typeof message === 'string' ? message : JSON.stringify(message));

    it('hands an eFuse report to the checker with the credential of the session', async () => {
      const { reader, identity } = await connectPaired(24);
      await reader.nextFrame((f) => f.type === FrameType.JSON);
      control(reader, { t: 'efuse.report', mac: 'dc:b4:d9:21:71:c8' });
      await new Promise((r) => setTimeout(r, 200));
      const [state, body] = (efuse.handle as jest.Mock).mock.calls.at(-1) as [
        { readerId: number; fingerprint: string },
        unknown,
      ];
      expect(state).toMatchObject({ readerId: 24, fingerprint: identity.fingerprint });
      expect(body).toMatchObject({ mac: 'dc:b4:d9:21:71:c8' });
    });

    it('plays the reader side of a conversion over the session and registers it as online', async () => {
      const { reader } = await connectPaired(26);
      await reader.nextFrame((f) => f.type === FrameType.JSON);
      expect(conversionRegistry.isOnline(26)).toBe(true);
      const device = new EmulatedConversionDevice({ partitionTableSha256: 'e'.repeat(64) });
      reader.playConversion(device);
      await new Promise((r) => setTimeout(r, 200));
      const [session, status] = (conversionProtocol.handle as jest.Mock).mock.calls.at(-1) as [
        { state: { readerId: number } },
        unknown,
      ];
      expect(session.state.readerId).toBe(26);
      expect(status).toMatchObject({ t: 'conversion.status', id: null, stage: 'none' });

      // A server command reaches the device through TLS, and its answer comes back the same way.
      (conversionProtocol.handle as jest.Mock).mockClear();
      expect(conversionRegistry.get(26)?.send({ t: 'conversion.preflight', id: 7 })).toBe(true);
      await new Promise((r) => setTimeout(r, 200));
      expect((conversionProtocol.handle as jest.Mock).mock.calls.at(-1)?.[1]).toMatchObject({
        t: 'conversion.preflight-report',
        id: 7,
        mac: device.mac,
      });

      reader.close();
      await reader.closed;
      await new Promise((r) => setTimeout(r, 100));
      expect(conversionRegistry.isOnline(26)).toBe(false);
      expect(conversionProtocol.onSessionClosed).toHaveBeenCalledWith(26);
    });

    it.each([
      ['an unknown type', { t: 'session.hello' }],
      ['another unknown type', { t: 'reader.hello' }],
      ['no type', { nonce: 'x' }],
      ['not JSON', 'not json'],
      ['a JSON array', '[]'],
    ])('closes the session on a control message with %s', async (_name, message) => {
      const { reader } = await connectPaired(25);
      await reader.nextFrame((f) => f.type === FrameType.JSON);
      control(reader, message);
      await reader.closed;
    });
  });
});
