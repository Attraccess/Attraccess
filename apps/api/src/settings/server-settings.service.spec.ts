import { EventEmitter2 } from '@nestjs/event-emitter';
import { SERVER_KEYS, SERVER_SETTINGS_DEFAULTS, serverSettings, useServerSettings } from './server-settings';
import {
  SERVER_SETTINGS_CHANGED_EVENT,
  SERVER_SETTINGS_REFRESH_MS,
  ServerSettingsService,
} from './server-settings.service';
import { SettingsStoreService } from './settings-store.service';

describe('ServerSettingsService', () => {
  /** The rows in the database, which every API node shares. */
  const rows = new Map<string, string>();
  const rowsPort = {
    findValue: jest.fn(async (_parent: string, key: string) => rows.get(key) ?? null),
    upsertValue: async (_parent: string, key: string, value: string) => void rows.set(key, value),
    remove: async (_parent: string, key: string) => void rows.delete(key),
  };
  const changed = jest.fn();
  let service: ServerSettingsService;

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    rows.clear();
    rows.set(SERVER_KEYS.licenseServerEnabled, 'true');
    useServerSettings(SERVER_SETTINGS_DEFAULTS);
    const events = new EventEmitter2();
    events.on(SERVER_SETTINGS_CHANGED_EVENT, changed);
    service = new ServerSettingsService(new SettingsStoreService(rowsPort as never, {} as never), events);
    await service.onModuleInit();
    changed.mockClear();
  });

  afterEach(() => {
    service.onApplicationShutdown();
    useServerSettings(SERVER_SETTINGS_DEFAULTS);
    jest.useRealTimers();
  });

  it('has the stored settings before the server listens, and does not start without them', async () => {
    expect(serverSettings().licenseServerEnabled).toBe(true);
    rowsPort.findValue.mockRejectedValueOnce(new Error('no database'));
    const other = new ServerSettingsService(new SettingsStoreService(rowsPort as never, {} as never));
    await expect(other.onModuleInit()).rejects.toThrow('no database');
  });

  it('applies and announces a saved opt-out at once', async () => {
    await service.update({ licenseServerEnabled: false });
    expect(rows.get(SERVER_KEYS.licenseServerEnabled)).toBe('false');
    expect(serverSettings().licenseServerEnabled).toBe(false);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('follows an opt-out another node saved, past its own cache', async () => {
    rows.set(SERVER_KEYS.licenseServerEnabled, 'false');
    await jest.advanceTimersByTimeAsync(SERVER_SETTINGS_REFRESH_MS);
    expect(serverSettings().licenseServerEnabled).toBe(false);
    expect(changed).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(SERVER_SETTINGS_REFRESH_MS);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('does not bring an old value back when a slow read ends after a save', async () => {
    let answer: (value: string) => void = () => undefined;
    rowsPort.findValue.mockImplementation(async (_parent, key) =>
      key === SERVER_KEYS.licenseServerEnabled
        ? new Promise<string>((resolve) => (answer = resolve))
        : (rows.get(key) ?? null),
    );
    const slow = service.refresh();
    const answerSlow = answer;
    rowsPort.findValue.mockImplementation(async (_parent, key) => rows.get(key) ?? null);

    await service.update({ licenseServerEnabled: false });
    answerSlow('true');

    expect((await slow).licenseServerEnabled).toBe(false);
    expect(serverSettings().licenseServerEnabled).toBe(false);
  });
});
