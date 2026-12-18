import { readerTimeZoneStub } from '../../reader-time-zone.test-fixture';
import { WebsocketService } from '../../websocket.service';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { AttractapAuthHandler } from './auth.handler';
import { AttractapEventType } from '../../websocket.types';
import { WebSocket } from 'ws';

describe('AttractapAuthHandler', () => {
  let handler: AttractapAuthHandler;
  let mockSocket: {
    id: string;
    readerId: number | null;
    readerName: string | null;
    readyState: number;
    state: Record<string, unknown>;
    sendMessage: jest.Mock;
    sendBinaryData: jest.Mock;
  };
  let mockAttractapService: { findReaderById: jest.Mock };
  let mockResourceListService: { sendResourceListToSocket: jest.Mock };
  let mockMetricsService: { attractapReaderConnected: { set: jest.Mock } };

  beforeEach(() => {
    jest.clearAllMocks();

    handler = new AttractapAuthHandler();
    mockSocket = {
      id: 'socket-1',
      readerId: null,
      readerName: null,
      readyState: WebSocket.OPEN,
      state: {},
      sendMessage: jest.fn().mockResolvedValue(undefined),
      sendBinaryData: jest.fn(),
    };
    mockAttractapService = { findReaderById: jest.fn() };
    mockResourceListService = { sendResourceListToSocket: jest.fn().mockResolvedValue(undefined) };
    mockMetricsService = { attractapReaderConnected: { set: jest.fn() } };

    (handler as any).attractapService = mockAttractapService;
    (handler as any).resourceListService = mockResourceListService;
    (handler as any).metricsService = mockMetricsService;
    (handler as any).readerTimeZone = readerTimeZoneStub();
    (handler as any).settingsService = { getDefaultLanguage: jest.fn().mockResolvedValue('de') };
    (handler as any).websocketService = new WebsocketService();
  });

  describe('authenticateSessionReader', () => {
    it('signs a paired reader in by its certificate and pushes the resource list', async () => {
      mockAttractapService.findReaderById.mockResolvedValue({ id: 42, name: 'Reader A', pairingState: 'paired' });

      await expect(handler.authenticateSessionReader(mockSocket as any, 42)).resolves.toBe(true);

      expect(mockSocket.readerId).toBe(42);
      expect(mockSocket.readerName).toBe('Reader A');
      expect(mockMetricsService.attractapReaderConnected.set).toHaveBeenCalledWith(
        { reader_id: '42', reader_name: 'Reader A' },
        1,
      );
      expect(mockResourceListService.sendResourceListToSocket).toHaveBeenCalledWith(mockSocket);
    });

    it('does not sign a reader in by certificate that is no longer paired', async () => {
      mockAttractapService.findReaderById.mockResolvedValue({ id: 42, name: 'Reader A', pairingState: 'revoked' });

      await expect(handler.authenticateSessionReader(mockSocket as any, 42)).resolves.toBe(false);

      expect(mockSocket.readerId).toBeNull();
      expect(mockResourceListService.sendResourceListToSocket).not.toHaveBeenCalled();
    });

    it('does not sign in a reader that no longer exists', async () => {
      mockAttractapService.findReaderById.mockResolvedValue(undefined);

      await expect(handler.authenticateSessionReader(mockSocket as any, 42)).resolves.toBe(false);

      expect(mockSocket.sendMessage).not.toHaveBeenCalled();
    });

    describe('reader time zone', () => {
      const serverTime = { epochMs: Date.parse('2026-07-15T12:00:00Z'), utcOffsetMinutes: 540 };

      it('sends the clock of the server with the sign-in, after one lookup of the reader', async () => {
        const serverTimeFor = jest.fn(() => serverTime);
        (handler as any).readerTimeZone = { ...readerTimeZoneStub(), serverTimeFor };
        mockAttractapService.findReaderById.mockResolvedValue({
          id: 42,
          name: 'Reader A',
          pairingState: 'paired',
          resources: [{ id: 5 }],
        });

        await expect(handler.authenticateSessionReader(mockSocket as any, 42)).resolves.toBe(true);

        expect(serverTimeFor).toHaveBeenCalledWith(42);
        const authenticated = mockSocket.sendMessage.mock.calls
          .map(([message]) => message.data)
          .filter((event) => event.type === AttractapEventType.READER_AUTHENTICATED);
        expect(authenticated).toEqual([
          expect.objectContaining({
            payload: expect.objectContaining({ serverTime, capabilities: { maintenance: true } }),
          }),
        ]);
        expect(mockAttractapService.findReaderById).toHaveBeenCalledTimes(1);
      });

      it('does not sign in when the socket closes during the lookup', async () => {
        mockAttractapService.findReaderById.mockImplementation(async () => {
          mockSocket.readyState = WebSocket.CLOSED;
          return { id: 42, name: 'Reader A', pairingState: 'paired', resources: [] };
        });

        await expect(handler.authenticateSessionReader(mockSocket as any, 42)).resolves.toBe(false);

        expect(mockSocket.readerId).toBeNull();
        expect(mockSocket.sendMessage).not.toHaveBeenCalled();
        expect(mockMetricsService.attractapReaderConnected.set).not.toHaveBeenCalled();
      });
    });
  });
});
