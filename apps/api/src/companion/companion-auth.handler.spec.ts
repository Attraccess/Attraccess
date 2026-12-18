import { Test, TestingModule } from '@nestjs/testing';
import { CompanionAuthHandler } from './companion-auth.handler';
import { CompanionService } from './companion.service';
import { CompanionGatewayService } from './companion-gateway.service';
import { CompanionEventType, CompanionSocket } from './companion.types';

function makeSocket(): CompanionSocket {
  return {
    id: 'test',
    deviceId: null,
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
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CompanionAuthHandler,
        { provide: CompanionService, useValue: mockService },
        { provide: CompanionGatewayService, useValue: mockGatewayService },
      ],
    }).compile();

    handler = module.get(CompanionAuthHandler);
  });

  describe('new device registration (empty payload)', () => {
    it('creates device and sends COMPANION_REGISTER_RESPONSE', async () => {
      mockService.createDevice.mockResolvedValue({ device: { id: 7 }, token: 'tok123' });

      const socket = makeSocket();
      await handler.handleAuthenticate(socket, {});

      expect(mockService.createDevice).toHaveBeenCalled();
      expect(socket.sendEvent).toHaveBeenCalledWith(CompanionEventType.COMPANION_REGISTER_RESPONSE, {
        id: 7,
        token: 'tok123',
      });
      expect(socket.deviceId).toBe(7);
    });
  });

  describe('existing device authentication', () => {
    it('sends COMPANION_AUTHENTICATED on valid credentials', async () => {
      const device = { id: 5, name: 'Lab PC', tokenHash: 'hash', locked: false };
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
