import { SERVER_KEYS, SERVER_SETTINGS_DEFAULTS, serverSettings, useServerSettings } from './server-settings';
import { SERVER_SETTINGS_REFRESH_MS, ServerSettingsService } from './server-settings.service';
import { SettingsStoreService } from './settings-store.service';

describe('ServerSettingsService', () => {
  /** The rows in the database, which every API node shares. */
  const rows = new Map<string, string>();
  const rowsPort = {
    findValue: jest.fn(async (_parent: string, key: string) => rows.get(key) ?? null),
    upsertValue: async (_parent: string, key: string, value: string) => void rows.set(key, value),
    remove: async (_parent: string, key: string) => void rows.delete(key),
  };
  let service: ServerSettingsService;

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    rows.clear();
    rows.set(SERVER_KEYS.trustProxy, '1');
    useServerSettings(SERVER_SETTINGS_DEFAULTS);
    service = new ServerSettingsService(new SettingsStoreService(rowsPort as never, {} as never));
    await service.onModuleInit();
  });

  afterEach(() => {
    service.onApplicationShutdown();
    useServerSettings(SERVER_SETTINGS_DEFAULTS);
    jest.useRealTimers();
  });

  it('has the stored settings before the server listens, and does not start without them', async () => {
    expect(serverSettings().trustProxy).toBe('1');
    rowsPort.findValue.mockRejectedValueOnce(new Error('no database'));
    const other = new ServerSettingsService(new SettingsStoreService(rowsPort as never, {} as never));
    await expect(other.onModuleInit()).rejects.toThrow('no database');
  });

  it('applies a saved setting at once', async () => {
    await service.update({ trustProxy: '2' });
    expect(rows.get(SERVER_KEYS.trustProxy)).toBe('2');
    expect(serverSettings().trustProxy).toBe('2');
  });

  it('follows a setting another node saved, past its own cache', async () => {
    rows.set(SERVER_KEYS.trustProxy, '2');
    await jest.advanceTimersByTimeAsync(SERVER_SETTINGS_REFRESH_MS);
    expect(serverSettings().trustProxy).toBe('2');
  });

  it('does not bring an old value back when a slow read ends after a save', async () => {
    let answer: (value: string) => void = () => undefined;
    rowsPort.findValue.mockImplementation(async (_parent, key) =>
      key === SERVER_KEYS.trustProxy ? new Promise<string>((resolve) => (answer = resolve)) : (rows.get(key) ?? null),
    );
    const slow = service.refresh();
    const answerSlow = answer;
    rowsPort.findValue.mockImplementation(async (_parent, key) => rows.get(key) ?? null);

    await service.update({ trustProxy: '2' });
    answerSlow('1');

    expect((await slow).trustProxy).toBe('2');
    expect(serverSettings().trustProxy).toBe('2');
  });
});
