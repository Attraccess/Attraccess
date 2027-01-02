import { Test, TestingModule } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { HandshakeRefusedError } from '../attractap/security/handshake-limiter';
import { CompanionAuthHandler } from './companion-auth.handler';
import { CompanionService } from './companion.service';
import { CompanionGatewayService } from './companion-gateway.service';
import { CompanionIpadLocks } from './ipad-locks.service';
import { PinPhotoSettingsService } from './pin/pin-photo-settings.service';
import { CompanionConnection } from './companion-connection-limits';
import { CompanionAuthenticateDto, CompanionEventType, CompanionSocket } from './companion.types';

const releaseSlot = jest.fn();
const giveBack = jest.fn();
const admitRegistration = jest.fn();
const close = jest.fn();
const connections: CompanionConnection[] = [];

function makeSocket(): CompanionSocket {
  const connection = new CompanionConnection({ on: jest.fn(), close }, releaseSlot, admitRegistration);
  connections.push(connection);
  return {
    id: 'test',
    deviceId: null,
    connection,
    sendEvent: jest.fn(),
  } as unknown as CompanionSocket;
}

const mockService = {
  createDevice: jest.fn(),
  findById: jest.fn(),
  verifyToken: jest.fn(),
  touchLastConnection: jest.fn(),
  getManifest: jest.fn(),
};

const mockGatewayService = {
  getResourcesForDevice: jest.fn(),
  deviceConnected: jest.fn((socket: CompanionSocket, device: { id: number }) => {
    socket.deviceId = device.id;
  }),
  lockTakenOver: jest.fn(),
};

describe('CompanionAuthHandler', () => {
  let handler: CompanionAuthHandler;

  beforeEach(async () => {
    jest.clearAllMocks();
    admitRegistration.mockReturnValue(giveBack);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CompanionAuthHandler,
        { provide: CompanionService, useValue: mockService },
        { provide: CompanionGatewayService, useValue: mockGatewayService },
        { provide: CompanionIpadLocks, useValue: {} },
        { provide: PinPhotoSettingsService, useValue: {} },
      ],
    }).compile();

    handler = module.get(CompanionAuthHandler);
  });

  afterEach(() => connections.splice(0).forEach((connection) => connection.closed()));

  describe('new device registration', () => {
    it('creates device and sends COMPANION_REGISTER_RESPONSE', async () => {
      mockService.createDevice.mockResolvedValue({ device: { id: 7 }, token: 'tok123' });

      const socket = makeSocket();
      await handler.handleRegister(socket);

      expect(mockService.createDevice).toHaveBeenCalledTimes(1);
      expect(socket.sendEvent).toHaveBeenCalledWith(CompanionEventType.COMPANION_REGISTER_RESPONSE, {
        id: 7,
        token: 'tok123',
      });
      expect(socket.deviceId).toBe(7);
      expect(releaseSlot).toHaveBeenCalledTimes(1);
      expect(giveBack).not.toHaveBeenCalled();
    });

    it('ignores a registration on a signed-in socket', async () => {
      const socket = makeSocket();
      socket.deviceId = 3;
      await handler.handleRegister(socket);
      expect(mockService.createDevice).not.toHaveBeenCalled();
      expect(admitRegistration).not.toHaveBeenCalled();
    });

    it('does not reply when too many PCs registered', async () => {
      admitRegistration.mockReturnValue(null);
      const socket = makeSocket();
      await handler.handleRegister(socket);
      expect(mockService.createDevice).not.toHaveBeenCalled();
      expect(socket.sendEvent).not.toHaveBeenCalled();
    });

    it('gives the budget back when the device cannot be created', async () => {
      mockService.createDevice.mockRejectedValue(new Error('database down'));
      await expect(handler.handleRegister(makeSocket())).rejects.toThrow('database down');
      expect(giveBack).toHaveBeenCalledTimes(1);
    });

    it('closes with 1013 and gives the budget back when too many wait', async () => {
      mockService.createDevice.mockRejectedValue(new HandshakeRefusedError('full'));
      const socket = makeSocket();
      await handler.handleRegister(socket);
      expect(close).toHaveBeenCalledWith(1013, expect.any(String));
      expect(giveBack).toHaveBeenCalledTimes(1);
      expect(socket.sendEvent).not.toHaveBeenCalled();
    });
  });

  describe('one answer per connection', () => {
    const device = { id: 5, name: 'Lab PC', tokenHash: 'hash', locked: false };

    beforeEach(() => {
      mockService.findById.mockReset().mockResolvedValue(device);
      mockService.verifyToken.mockReset().mockResolvedValue(true);
      mockGatewayService.getResourcesForDevice.mockResolvedValue([]);
      mockService.getManifest.mockReturnValue(null);
    });

    it('checks no more tokens after a sign-in', async () => {
      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 5, token: 'abc' });
      await handler.handleAuthenticate(socket, { id: 5, token: 'abc' });
      expect(mockService.verifyToken).toHaveBeenCalledTimes(1);
      expect(socket.sendEvent).toHaveBeenCalledTimes(1);
      expect(releaseSlot).toHaveBeenCalledTimes(1);
    });

    it('looks no second PC up after an unknown one', async () => {
      mockService.findById.mockResolvedValue(null);
      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 99, token: 'abc' });
      await handler.handleAuthenticate(socket, { id: 99, token: 'abc' });
      expect(mockService.findById).toHaveBeenCalledTimes(1);
      expect(socket.sendEvent).toHaveBeenCalledTimes(1);
    });

    it.each([2_147_483_648, -3_000_000_000])('refuses the id %d, which no PC can have, without a query', async (id) => {
      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id, token: 'abc' });
      await handler.handleAuthenticate(socket, { id, token: 'abc' });
      expect(mockService.findById).not.toHaveBeenCalled();
      expect(socket.sendEvent).toHaveBeenCalledTimes(1);
      expect(socket.sendEvent).toHaveBeenCalledWith(CompanionEventType.COMPANION_UNAUTHORIZED, expect.anything());
    });

    it('keeps the slot and the time limit after a failed sign-in', async () => {
      jest.useFakeTimers();
      try {
        mockService.verifyToken.mockResolvedValue(false);
        const socket = makeSocket();
        jest.advanceTimersByTime(20_000);
        await handler.handleAuthenticate(socket, { id: 5, token: 'wrong' });
        expect(releaseSlot).not.toHaveBeenCalled();
        jest.advanceTimersByTime(9_999);
        expect(close).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(close).toHaveBeenCalledWith(1008, expect.any(String));
      } finally {
        jest.useRealTimers();
      }
    });

    it('does not count an error during the token check as a failed sign-in', async () => {
      mockService.verifyToken.mockRejectedValueOnce(new Error('broken'));
      const socket = makeSocket();
      await expect(handler.handleAuthenticate(socket, { id: 5, token: 'abc' })).rejects.toThrow('broken');
      expect(socket.sendEvent).not.toHaveBeenCalled();
      await handler.handleAuthenticate(socket, { id: 5, token: 'abc' });
      expect(socket.sendEvent).toHaveBeenCalledWith(CompanionEventType.COMPANION_AUTHENTICATED, expect.anything());
    });

    it('closes with 1013 and refuses nothing when too many wait', async () => {
      mockService.verifyToken.mockRejectedValue(new HandshakeRefusedError('full'));
      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 5, token: 'abc' });
      expect(close).toHaveBeenCalledWith(1013, expect.any(String));
      expect(socket.sendEvent).not.toHaveBeenCalled();
      expect(socket.connection.signInAnswered).toBe(false);
    });

    it('closes when something fails after the token check, and checks no other token', async () => {
      mockService.touchLastConnection.mockRejectedValueOnce(new Error('database down'));
      const socket = makeSocket();
      await expect(handler.handleAuthenticate(socket, { id: 5, token: 'abc' })).rejects.toThrow('database down');
      expect(close).toHaveBeenCalledWith(1011, expect.any(String));
      await handler.handleAuthenticate(socket, { id: 5, token: 'abc' });
      expect(mockService.verifyToken).toHaveBeenCalledTimes(1);
      expect(socket.sendEvent).not.toHaveBeenCalled();
    });

    it('closes when a PC that just registered cannot be looked up', async () => {
      mockService.createDevice.mockResolvedValue({ device, token: 'abc' });
      mockService.findById.mockRejectedValue(new Error('database down'));
      const socket = makeSocket();
      await handler.handleRegister(socket);
      await expect(handler.handleAuthenticate(socket, { id: 5, token: 'abc' })).rejects.toThrow('database down');
      expect(close).toHaveBeenCalledWith(1011, expect.any(String));
    });

    it.each([true, false])('does nothing more when the socket closed during a token check (%s)', async (valid) => {
      let finish = (_valid: boolean) => undefined as void;
      mockService.verifyToken.mockReturnValue(new Promise<boolean>((resolve) => (finish = resolve)));
      const socket = makeSocket();
      const attempt = handler.handleAuthenticate(socket, { id: 5, token: 'abc' });
      await new Promise(setImmediate);
      expect(mockService.verifyToken).toHaveBeenCalledWith(device, 'abc', expect.any(AbortSignal));
      socket.connection.closed();
      finish(valid);
      await attempt;
      expect(mockService.touchLastConnection).not.toHaveBeenCalled();
      expect(mockGatewayService.deviceConnected).not.toHaveBeenCalled();
      expect(socket.sendEvent).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['token', 128],
    ['arch', 32],
    ['appVersion', 64],
    ['updateExtension', 16],
  ])('accepts a %s of at most %d characters', async (field, max) => {
    const errors = (length: number) =>
      validate(plainToInstance(CompanionAuthenticateDto, { [field]: 'x'.repeat(length) }));
    expect(await errors(max)).toHaveLength(0);
    expect(await errors(max + 1)).toHaveLength(1);
  });

  describe('sign-in without credentials', () => {
    it('creates nothing and is refused once', async () => {
      const socket = makeSocket();
      await handler.handleAuthenticate(socket, {});
      await handler.handleAuthenticate(socket, {});
      expect(mockService.createDevice).not.toHaveBeenCalled();
      expect(socket.sendEvent).toHaveBeenCalledTimes(1);
      expect(socket.sendEvent).toHaveBeenCalledWith(CompanionEventType.COMPANION_UNAUTHORIZED, {
        message: 'PLEASE_REREGISTER',
      });
    });
  });

  describe('existing device authentication', () => {
    it('sends COMPANION_AUTHENTICATED on valid credentials', async () => {
      const device = { id: 5, name: 'Lab PC', tokenHash: 'hash', locked: false, autoLogoffSeconds: 90 };
      mockService.findById.mockResolvedValue(device);
      mockService.verifyToken.mockResolvedValue(true);
      mockService.touchLastConnection.mockResolvedValue(undefined);
      mockGatewayService.getResourcesForDevice.mockResolvedValue([{ id: 42, name: '3D Printer' }]);
      mockService.getManifest.mockReturnValue(null);

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 5, token: 'abc', platform: 'linux', appVersion: '1.0.0' });

      expect(socket.sendEvent).toHaveBeenCalledWith(CompanionEventType.COMPANION_AUTHENTICATED, {
        deviceId: 5,
        name: 'Lab PC',
        resources: [{ id: 42, name: '3D Printer' }],
        locked: false,
        autoLogoffSeconds: 90,
        pinEvents: true,
      });
      expect(socket.deviceId).toBe(5);
    });

    it('echoes persisted locked=true so a restarted device re-locks', async () => {
      mockService.findById.mockResolvedValue({ id: 5, name: 'Lab PC', tokenHash: 'hash', locked: true });
      mockService.verifyToken.mockResolvedValue(true);
      mockService.touchLastConnection.mockResolvedValue(undefined);
      mockGatewayService.getResourcesForDevice.mockResolvedValue([]);
      mockService.getManifest.mockReturnValue(null);

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 5, token: 'abc' });

      const call = (socket.sendEvent as jest.Mock).mock.calls.find(
        (c) => c[0] === CompanionEventType.COMPANION_AUTHENTICATED,
      );
      expect(call[1]).toMatchObject({ locked: true });
    });

    it('tells a lock command that came before the PC counted as connected', async () => {
      const device = { id: 5, name: 'Lab PC', tokenHash: 'hash', locked: false };
      mockService.findById.mockResolvedValueOnce(device).mockResolvedValueOnce({ ...device, locked: true });
      mockService.verifyToken.mockResolvedValue(true);
      mockService.touchLastConnection.mockResolvedValue(undefined);
      mockGatewayService.getResourcesForDevice.mockResolvedValue([]);
      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 5, token: 'abc' });
      expect(socket.sendEvent).toHaveBeenCalledWith(
        CompanionEventType.COMPANION_AUTHENTICATED,
        expect.objectContaining({ locked: true }),
      );
      expect(mockGatewayService.lockTakenOver).toHaveBeenCalledWith(5, true);
      const [connected] = mockGatewayService.deviceConnected.mock.invocationCallOrder;
      expect(mockService.findById.mock.invocationCallOrder[1]).toBeGreaterThan(connected);
    });

    it('keeps a lock command that was sent while the stored state was read', async () => {
      const device = { id: 5, name: 'Lab PC', tokenHash: 'hash', locked: false };
      const socket = makeSocket();
      mockService.findById.mockResolvedValueOnce(device).mockImplementationOnce(async () => {
        socket.toldLocked = true;
        return device;
      });
      mockService.verifyToken.mockResolvedValue(true);
      mockGatewayService.getResourcesForDevice.mockResolvedValue([]);
      await handler.handleAuthenticate(socket, { id: 5, token: 'abc' });
      expect(socket.sendEvent).toHaveBeenCalledWith(
        CompanionEventType.COMPANION_AUTHENTICATED,
        expect.objectContaining({ locked: true }),
      );
      expect(mockGatewayService.lockTakenOver).not.toHaveBeenCalled();
    });

    it('sends COMPANION_UNAUTHORIZED when device not found', async () => {
      mockService.findById.mockResolvedValue(null);

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 99, token: 'whatever' });

      expect(socket.sendEvent).toHaveBeenCalledWith(CompanionEventType.COMPANION_UNAUTHORIZED, {
        message: 'PLEASE_REREGISTER',
      });
      expect(socket.deviceId).toBeNull();
    });

    it('sends COMPANION_UNAUTHORIZED on invalid token', async () => {
      mockService.findById.mockResolvedValue({ id: 5, tokenHash: 'hash' });
      mockService.verifyToken.mockResolvedValue(false);

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 5, token: 'wrong' });

      expect(socket.sendEvent).toHaveBeenCalledWith(CompanionEventType.COMPANION_UNAUTHORIZED, {
        message: 'PLEASE_REREGISTER',
      });
    });

    it('sends COMPANION_UPDATE_AVAILABLE when version is outdated', async () => {
      mockService.findById.mockResolvedValue({ id: 5, name: 'PC', tokenHash: 'h' });
      mockService.verifyToken.mockResolvedValue(true);
      mockService.touchLastConnection.mockResolvedValue(undefined);
      mockGatewayService.getResourcesForDevice.mockResolvedValue([]);
      mockService.getManifest.mockReturnValue({
        version: '2.0.0',
        buildId: 'abc',
        platforms: [{ platform: 'linux', arch: 'x64', filename: 'companion-linux-x64.AppImage' }],
      });

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 5, token: 'tok', platform: 'linux', appVersion: '1.0.0' });

      const calls = (socket.sendEvent as jest.Mock).mock.calls;
      const updateCall = calls.find((c) => c[0] === CompanionEventType.COMPANION_UPDATE_AVAILABLE);
      expect(updateCall).toBeDefined();
      expect(updateCall[1]).toMatchObject({ version: '2.0.0', downloadUrl: '/api/companion/download/linux/x64' });
      expect(updateCall[1].sha256).toBeUndefined();
    });

    it('includes sha256 in COMPANION_UPDATE_AVAILABLE when manifest provides it', async () => {
      mockService.findById.mockResolvedValue({ id: 5, name: 'PC', tokenHash: 'h' });
      mockService.verifyToken.mockResolvedValue(true);
      mockService.touchLastConnection.mockResolvedValue(undefined);
      mockGatewayService.getResourcesForDevice.mockResolvedValue([]);
      mockService.getManifest.mockReturnValue({
        version: '2.0.0',
        buildId: 'abc',
        platforms: [
          { platform: 'linux', arch: 'x64', filename: 'companion-linux-x64.AppImage', sha256: 'deadbeef1234' },
        ],
      });

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 5, token: 'tok', platform: 'linux', appVersion: '1.0.0' });

      const calls = (socket.sendEvent as jest.Mock).mock.calls;
      const updateCall = calls.find((c) => c[0] === CompanionEventType.COMPANION_UPDATE_AVAILABLE);
      expect(updateCall[1]).toMatchObject({ version: '2.0.0', sha256: 'deadbeef1234' });
    });

    it.each(['signed.token', undefined])('passes the signed release of the manifest on: %s', async (signedRelease) => {
      mockService.findById.mockResolvedValue({ id: 5, name: 'PC', tokenHash: 'h' });
      mockService.verifyToken.mockResolvedValue(true);
      mockService.touchLastConnection.mockResolvedValue(undefined);
      mockGatewayService.getResourcesForDevice.mockResolvedValue([]);
      mockService.getManifest.mockReturnValue({
        version: '2.0.0',
        buildId: 'abc',
        platforms: [{ platform: 'linux', arch: 'x64', filename: 'companion.AppImage', sha256: 'deadbeef' }],
        signedRelease,
      });

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 5, token: 'tok', platform: 'linux', appVersion: '1.8.1' });

      // sha256, version and downloadUrl stay for compatibility.
      expect(socket.sendEvent).toHaveBeenCalledWith(CompanionEventType.COMPANION_UPDATE_AVAILABLE, {
        version: '2.0.0',
        downloadUrl: '/api/companion/download/linux/x64',
        sha256: 'deadbeef',
        ...(signedRelease ? { signedRelease } : {}),
      });
    });

    it('serves arch-matched binary when arch is provided', async () => {
      mockService.findById.mockResolvedValue({ id: 5, name: 'PC', tokenHash: 'h' });
      mockService.verifyToken.mockResolvedValue(true);
      mockService.touchLastConnection.mockResolvedValue(undefined);
      mockGatewayService.getResourcesForDevice.mockResolvedValue([]);
      mockService.getManifest.mockReturnValue({
        version: '2.0.0',
        buildId: 'abc',
        platforms: [
          { platform: 'linux', arch: 'x64', filename: 'companion-linux-x64.AppImage' },
          { platform: 'linux', arch: 'arm64', filename: 'companion-linux-arm64.AppImage' },
        ],
      });

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, {
        id: 5,
        token: 'tok',
        platform: 'linux',
        arch: 'arm64',
        appVersion: '1.0.0',
      });

      const calls = (socket.sendEvent as jest.Mock).mock.calls;
      const updateCall = calls.find((c) => c[0] === CompanionEventType.COMPANION_UPDATE_AVAILABLE);
      expect(updateCall[1]).toMatchObject({ downloadUrl: '/api/companion/download/linux/arm64' });
    });

    it.each([
      ['another processor type only', 'linux', 'arm64'],
      ['nothing for the platform', 'win32', 'x64'],
    ])('offers no update when the manifest has %s', async (_case, platform, arch) => {
      mockService.findById.mockResolvedValue({ id: 5, name: 'PC', tokenHash: 'h' });
      mockService.verifyToken.mockResolvedValue(true);
      mockService.getManifest.mockReturnValue({
        version: '2.0.0',
        buildId: 'abc',
        platforms: [{ platform: 'linux', arch: 'x64', filename: 'companion-linux-x64.AppImage' }],
      });

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 5, token: 'tok', platform, arch, appVersion: '1.0.0' });

      const calls = (socket.sendEvent as jest.Mock).mock.calls;
      expect(calls.map((c) => c[0])).toEqual([CompanionEventType.COMPANION_AUTHENTICATED]);
    });

    const darwinManifest = (platforms: Array<{ arch: string; filename: string }>) => ({
      version: '2.0.0',
      buildId: 'abc',
      platforms: platforms.map((p) => ({ platform: 'darwin', ...p })),
    });

    it.each([
      // Each arch is listed second once, so a match that ignored the arch would pick the wrong ZIP.
      [
        'arm64',
        [
          { arch: 'x64', filename: 'companion_mac_x64.zip' },
          { arch: 'arm64', filename: 'companion_mac_arm64.zip' },
        ],
      ],
      [
        'x64',
        [
          { arch: 'arm64', filename: 'companion_mac_arm64.zip' },
          { arch: 'x64', filename: 'companion_mac_x64.zip' },
        ],
      ],
    ])('serves the darwin %s ZIP to a darwin client of that arch', async (arch, platforms) => {
      mockService.findById.mockResolvedValue({ id: 5, name: 'Mac', tokenHash: 'h' });
      mockService.verifyToken.mockResolvedValue(true);
      mockService.touchLastConnection.mockResolvedValue(undefined);
      mockGatewayService.getResourcesForDevice.mockResolvedValue([]);
      mockService.getManifest.mockReturnValue(darwinManifest(platforms));

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, {
        id: 5,
        token: 'tok',
        platform: 'darwin',
        arch,
        appVersion: '1.0.0',
        updateExtension: '.zip',
      });

      const calls = (socket.sendEvent as jest.Mock).mock.calls;
      const updateCall = calls.find((c) => c[0] === CompanionEventType.COMPANION_UPDATE_AVAILABLE);
      expect(updateCall[1]).toMatchObject({ downloadUrl: `/api/companion/download/darwin/${arch}` });
    });

    it.each([
      ['a DMG-era client that sends no update extension', undefined],
      ['a client that installs a different format', '.dmg'],
    ])('does not offer the macOS ZIP to %s', async (_case, updateExtension) => {
      mockService.findById.mockResolvedValue({ id: 5, name: 'Mac', tokenHash: 'h' });
      mockService.verifyToken.mockResolvedValue(true);
      mockService.touchLastConnection.mockResolvedValue(undefined);
      mockGatewayService.getResourcesForDevice.mockResolvedValue([]);
      mockService.getManifest.mockReturnValue(darwinManifest([{ arch: 'arm64', filename: 'companion_mac_arm64.zip' }]));

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, {
        id: 5,
        token: 'tok',
        platform: 'darwin',
        arch: 'arm64',
        appVersion: '1.0.0',
        updateExtension,
      });

      const calls = (socket.sendEvent as jest.Mock).mock.calls;
      expect(calls.every((c) => c[0] !== CompanionEventType.COMPANION_UPDATE_AVAILABLE)).toBe(true);
    });

    it('does not send COMPANION_UPDATE_AVAILABLE when version is current', async () => {
      mockService.findById.mockResolvedValue({ id: 5, name: 'PC', tokenHash: 'h' });
      mockService.verifyToken.mockResolvedValue(true);
      mockService.touchLastConnection.mockResolvedValue(undefined);
      mockGatewayService.getResourcesForDevice.mockResolvedValue([]);
      mockService.getManifest.mockReturnValue({
        version: '1.0.0',
        buildId: 'abc',
        platforms: [{ platform: 'linux', arch: 'x64', filename: 'companion-linux-x64.AppImage' }],
      });

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, { id: 5, token: 'tok', platform: 'linux', appVersion: '1.0.0' });

      const calls = (socket.sendEvent as jest.Mock).mock.calls;
      expect(calls.every((c) => c[0] !== CompanionEventType.COMPANION_UPDATE_AVAILABLE)).toBe(true);
    });
  });
});
