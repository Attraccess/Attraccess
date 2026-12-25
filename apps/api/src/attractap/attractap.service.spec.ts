import { BadRequestException } from '@nestjs/common';
import type { AttractapCardOwner, AttractapNfcCard } from '@attraccess/application-models';
import { ResourceType } from '@attraccess/application-models';
import { parseReportedBuild } from './security/session-security-state';
import { AttractapService, SYMBOLICATION_CONCURRENCY } from './attractap.service';
import { ReaderUpdatedEvent } from './events';
import { EncryptionService } from '../encryption/encryption.service';
import { MetricsService } from '../metrics/metrics.service';
import { CoredumpSymbolicationService } from './coredump-symbolication.service';
import { NotificationDispatchService } from '../notifications/notification-dispatch.service';
import { NotificationCategory } from '../notifications/notification-types';
import { AttractapFirmwareService } from './firmware.service';
import { CardAlreadyEnrolledError } from './card-store.port';
import {
  FakeCardStore,
  FakeCrashReportStore,
  FakeReaderStore,
  makeReader,
  makeResource,
} from './attractap-fake-stores.test-fixture';

describe.each(['en', 'de', 'de-DE', undefined, 'fr'])('AttractapService RFID card notifications (%s)', (locale) => {
  let service: AttractapService;
  let cards: FakeCardStore;
  let notifications: { dispatch: jest.Mock };

  const user = { id: 12, username: 'jane', locale } as AttractapCardOwner;
  const seedCard = (): AttractapNfcCard => ({
    id: 7,
    uid: '04AABBCC',
    key: 'secret',
    keyNo: 1,
    user,
    isActive: true,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    lastSeen: new Date(0),
  });

  beforeEach(() => {
    notifications = { dispatch: jest.fn().mockResolvedValue(undefined) };
    cards = new FakeCardStore();
    cards.cards.push(seedCard());
    // The fake store has no user rows: it hands the seeded owner back, as the real store reads it.
    jest.spyOn(cards, 'create').mockImplementation(async () => seedCard());

    service = new AttractapService(
      cards,
      new FakeReaderStore(),
      new FakeCrashReportStore(),
      { emit: jest.fn() } as never,
      {
        encrypt: jest.fn((value: string) => `encrypted:${value}`),
        decryptIfEncrypted: jest.fn((value: string) => value),
      } as unknown as EncryptionService,
      {} as MetricsService,
      {} as CoredumpSymbolicationService,
      {} as AttractapFirmwareService,
      notifications as unknown as NotificationDispatchService,
      {} as never,
    );
  });

  it('stores a UID-only card with its type and no key, without encrypting anything', async () => {
    const encryption = (service as unknown as { encryptionService: { encrypt: jest.Mock } }).encryptionService;

    await service.createNFCCard(user, { uid: '04aabbccddeeff', type: 'uid-only', key: null, keyNo: null });

    expect(cards.create).toHaveBeenCalledWith(
      user,
      { uid: '04aabbccddeeff', type: 'uid-only', key: null, keyNo: null },
      true,
    );
    expect(encryption.encrypt).not.toHaveBeenCalled();
  });

  it('notifies the card owner when an RFID card is registered', async () => {
    await service.createNFCCard(user, { uid: '04AABBCC', key: 'secret', keyNo: 1 });

    expect(cards.create).toHaveBeenCalledWith(user, { uid: '04AABBCC', key: 'encrypted:secret', keyNo: 1 }, true);
    expect(notifications.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        category: NotificationCategory.NFC_CARDS,
        recipients: [user],
        title: expect.any(Function),
        body: expect.any(Function),
        url: '/attractap/nfc-cards',
        dedupeKey: 'nfc-card-7-registered',
      }),
    );
    const request = notifications.dispatch.mock.calls[0][0];
    expect(request.title(user)).toBe(locale?.startsWith('de') ? 'RFID-Karte registriert' : 'RFID card registered');
    expect(request.body(user)).toBe(
      locale?.startsWith('de')
        ? 'RFID-Karte #7 wurde für Ihr Konto registriert.'
        : 'RFID card #7 was registered for your account.',
    );
  });

  it('notifies nobody and switches nothing off when another record holds the UID in another letter case', async () => {
    // The store's own create: the seeded card holds 04AABBCC.
    jest.mocked(cards.create).mockRestore();

    await expect(service.createNFCCard(user, { uid: '04aabbcc', key: 'secret', keyNo: 1 })).rejects.toBeInstanceOf(
      CardAlreadyEnrolledError,
    );

    expect(notifications.dispatch).not.toHaveBeenCalled();
    expect(cards.cards.map((card) => [card.id, card.isActive])).toEqual([[7, true]]);
  });

  it('answers CARD_OWNER_DELETED when the card to activate belongs to a deleted user', async () => {
    cards.cards[0].user = undefined;

    await expect(service.activateNFCCard(7)).rejects.toThrow(new BadRequestException('CARD_OWNER_DELETED'));
    expect(notifications.dispatch).not.toHaveBeenCalled();
  });

  it('deactivates and deletes the card of a deleted user, notifying nobody', async () => {
    cards.cards[0].user = undefined;

    await expect(service.deactivateNFCCard(7)).resolves.toMatchObject({ id: 7, isActive: false });
    await expect(service.deleteNFCCard(7)).resolves.toBe(true);
    expect(notifications.dispatch).not.toHaveBeenCalled();
  });

  it('notifies the card owner when an RFID card is activated', async () => {
    await service.activateNFCCard(7);

    expect(notifications.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        category: NotificationCategory.NFC_CARDS,
        recipients: [user],
        title: expect.any(Function),
        body: expect.any(Function),
        url: '/attractap/nfc-cards',
        dedupeKey: 'nfc-card-7-activated',
      }),
    );
    const request = notifications.dispatch.mock.calls[0][0];
    expect(request.title(user)).toBe(locale?.startsWith('de') ? 'RFID-Karte aktiviert' : 'RFID card activated');
    expect(request.body(user)).toBe(
      locale?.startsWith('de') ? 'RFID-Karte #7 wurde aktiviert.' : 'RFID card #7 was activated.',
    );
  });

  it('notifies the card owner when an RFID card is deactivated', async () => {
    await service.deactivateNFCCard(7);

    expect(notifications.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        category: NotificationCategory.NFC_CARDS,
        recipients: [user],
        title: expect.any(Function),
        body: expect.any(Function),
        url: '/attractap/nfc-cards',
        dedupeKey: 'nfc-card-7-deactivated',
      }),
    );
    const request = notifications.dispatch.mock.calls[0][0];
    expect(request.title(user)).toBe(locale?.startsWith('de') ? 'RFID-Karte deaktiviert' : 'RFID card deactivated');
    expect(request.body(user)).toBe(
      locale?.startsWith('de') ? 'RFID-Karte #7 wurde deaktiviert.' : 'RFID card #7 was deactivated.',
    );
  });

  it('notifies the card owner when an RFID card is deleted', async () => {
    await service.deleteNFCCard(7);

    expect(notifications.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        category: NotificationCategory.NFC_CARDS,
        recipients: [user],
        title: expect.any(Function),
        body: expect.any(Function),
        url: '/attractap/nfc-cards',
        dedupeKey: 'nfc-card-7-deleted',
      }),
    );
    const request = notifications.dispatch.mock.calls[0][0];
    expect(request.title(user)).toBe(locale?.startsWith('de') ? 'RFID-Karte gelöscht' : 'RFID card deleted');
    expect(request.body(user)).toBe(
      locale?.startsWith('de')
        ? 'RFID-Karte #7 wurde aus Ihrem Konto gelöscht.'
        : 'RFID card #7 was deleted from your account.',
    );
  });
});

describe('AttractapService reader maintenance and crash reports', () => {
  const setup = () => {
    const readers = new FakeReaderStore();
    const reader = readers.add(
      makeReader({ id: 4, firmware: { ...makeReader().firmware, name: 'Reader', variant: 'standard' } }),
    );
    reader.firmware.capabilities.resourceSelection = false;
    reader.resources = [];
    readers.resources.set(1, { ...makeResource(1), name: 'Lathe', type: ResourceType.Machine });
    readers.resources.set(2, { ...makeResource(2), name: 'Side Door', type: ResourceType.Door, accessOnly: true });
    const reports = new FakeCrashReportStore();
    const events = { emit: jest.fn() };
    const symbolication = {
      symbolicate: jest.fn().mockResolvedValue({ buildId: 'build', status: 'completed', backtrace: 'task: main' }),
    };
    const firmware = { getFirmwareDefinition: jest.fn().mockReturnValue({ version: '2.0' }) };
    const service = new AttractapService(
      new FakeCardStore(),
      readers,
      reports,
      events as never,
      {} as never,
      {} as never,
      symbolication as never,
      firmware as never,
      {} as never,
      {} as never,
    );
    return { service, readers, reader, reports, events, symbolication, firmware };
  };
  it('updates reader settings, limits resources for unsupported firmware, and emits the saved reader', async () => {
    const { service, readers, events } = setup();
    const result = await service.updateReader(4, { name: 'Renamed', ledBrightness: 0, connectedResourceIds: [1, 2] });
    expect(result).toMatchObject({ name: 'Renamed', ledBrightness: 0, resources: [{ id: 1 }] });
    // Only editable fields reach the store, never credential columns.
    expect(readers.edits).toEqual([{ id: 4, edit: { name: 'Renamed', ledBrightness: 0, resourceIds: [1] } }]);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });
  it('allows resource selection when supported and can clear attachments without emitting an event', async () => {
    const { service, reader, events } = setup();
    reader.firmware.capabilities.resourceSelection = true;
    expect((await service.updateReader(4, { connectedResourceIds: [1, 2] }, false)).resources).toHaveLength(2);
    expect((await service.updateReader(4, { connectedResourceIds: [] }, false)).resources).toEqual([]);
    expect(events.emit).not.toHaveBeenCalled();
  });
  it('uses the firmware of the same update to decide how many resources a reader may link', async () => {
    const { service, reader } = setup();
    reader.firmware.capabilities.resourceSelection = false;
    const firmware = { ...reader.firmware, capabilities: { ...reader.firmware.capabilities, resourceSelection: true } };
    expect((await service.updateReader(4, { firmware, connectedResourceIds: [1, 2] }, false)).resources).toHaveLength(
      2,
    );
  });
  it('fails for a reader that does not exist', async () => {
    const { service } = setup();
    await expect(service.updateReader(99, { name: 'x' })).rejects.toThrow('Reader with ID 99 not found');
  });
  it('deletes a reader and announces it only when one was deleted', async () => {
    const { service, events } = setup();
    expect(await service.deleteReader(99)).toBe(false);
    expect(events.emit).not.toHaveBeenCalled();
    expect(await service.deleteReader(4)).toBe(true);
    expect(events.emit).toHaveBeenCalledWith('reader.deleted', expect.objectContaining({ readerId: 4 }));
  });
  it('keeps secured only for a release secure build of a regular variant', async () => {
    const { service, reader } = setup();
    const secure = { profile: 'secure' as const, release: true, secureVersion: 1, variant: 'attractap-touch-v2' };
    const securedReader = () => {
      reader.secured = true;
      reader.securedAt = new Date();
    };
    securedReader();
    await service.recordReaderBuild(4, secure);
    expect(reader.secured).toBe(true);
    for (const build of [
      { ...secure, variant: 'attractap-touch-v2-demo' },
      { ...secure, release: false },
      { ...secure, profile: 'secure-lab' as const },
      { ...secure, profile: 'plain' as const },
    ]) {
      securedReader();
      await service.recordReaderBuild(4, build);
      expect(reader).toMatchObject({ secured: false, securedAt: null, firmwareProfile: build.profile });
    }
  });
  it('writes the reported build only when it differs from the stored one', async () => {
    const { service, reader, readers } = setup();
    const secure = { profile: 'secure' as const, release: true, secureVersion: 1, variant: 'attractap-touch-v2' };
    await service.recordReaderBuild(4, secure);
    expect(readers.securityPatches).toEqual([{ id: 4, patch: { firmwareProfile: 'secure', secureVersion: 1 } }]);
    // Every reconnect reports the same build again: nothing to write, also for a plain reader.
    await service.recordReaderBuild(4, secure);
    expect(readers.securityPatches).toHaveLength(1);
    const plain = { profile: 'plain' as const, release: true, secureVersion: null, variant: 'attractap-touch-v2' };
    await service.recordReaderBuild(4, plain);
    await service.recordReaderBuild(4, plain);
    expect(readers.securityPatches.slice(1)).toEqual([
      { id: 4, patch: { firmwareProfile: 'plain', secureVersion: null } },
    ]);
    // A plain build of a reader that is still marked secured clears it, and only that changes.
    reader.secured = true;
    reader.securedAt = new Date();
    await service.recordReaderBuild(4, plain);
    expect(readers.securityPatches[2]).toEqual({ id: 4, patch: { secured: false, securedAt: null } });
    await service.recordReaderBuild(99, plain);
    expect(readers.securityPatches).toHaveLength(3);
  });
  it('never marks a reader secured because its firmware info says so', async () => {
    const { service, reader } = setup();
    await service.recordReaderBuild(4, parseReportedBuild({ profile: 'secure', release: true, secured: true }));
    expect(reader).toMatchObject({ secured: false, securedAt: null, firmwareProfile: 'secure' });
  });
  it('lists paired readers only, keeping resources out unless asked for', async () => {
    const { service, readers } = setup();
    readers.add(makeReader({ id: 5, pairingState: 'revoked' }));
    expect((await service.getPairedReaders()).map((r) => r.id)).toEqual([4]);
    expect((await service.getReadersToPair()).map((r) => r.id)).toEqual([5]);
  });

  it('refuses to assign a resource the reader cannot serve', async () => {
    const { service, readers } = setup();
    readers.resources.set(3, { ...makeResource(3), name: 'Unknown', type: 'unknown' as ResourceType });

    await expect(service.updateReader(4, { connectedResourceIds: [3] }, false)).rejects.toThrow(
      'This reader cannot serve "Unknown"',
    );
    expect(readers.edits).toEqual([]);
  });
  it('drops the resource links of a reader once, when it first reports itself as a BLE Bridge', async () => {
    const { service, readers, reader, events } = setup();
    const firmware = (nfc: boolean) => ({ ...reader.firmware, capabilities: { ...reader.firmware.capabilities, nfc } });
    reader.allowPluginBle = true;
    reader.resources = [makeResource(1)];

    await service.updateReaderFirmware(4, firmware(true));
    expect(reader.resources.map((r) => r.id)).toEqual([1]);
    expect(readers.edits.at(-1)?.edit).not.toHaveProperty('resourceIds');

    await service.updateReaderFirmware(4, firmware(false));
    expect(reader.resources).toEqual([]);
    expect(readers.edits.at(-1)?.edit).toMatchObject({ resourceIds: [] });
    expect(events.emit).toHaveBeenCalledTimes(1);

    // A bridge that already said nfc:false is left alone on reconnect.
    await service.updateReaderFirmware(4, firmware(false));
    expect(readers.edits.at(-1)?.edit).not.toHaveProperty('resourceIds');
    expect(events.emit).toHaveBeenCalledTimes(1);
  });
  it('opens a reader for plugin BLE once, when it first reports itself as a BLE Bridge', async () => {
    const { service, readers, reader, events } = setup();
    const firmware = (nfc: boolean) => ({ ...reader.firmware, capabilities: { ...reader.firmware.capabilities, nfc } });
    await service.updateReaderFirmware(4, firmware(true));
    expect(reader.allowPluginBle).toBe(false);
    expect(events.emit).not.toHaveBeenCalled();

    await service.updateReaderFirmware(4, firmware(false));
    expect(reader.allowPluginBle).toBe(true);
    expect(readers.edits.at(-1)?.edit).toMatchObject({ allowPluginBle: true });
    // Running advertisement watches learn about the newly opened reader from the event.
    expect(events.emit).toHaveBeenCalledTimes(1);
    expect(events.emit).toHaveBeenLastCalledWith(
      ReaderUpdatedEvent.EVENT_NAME,
      expect.objectContaining({ reader: expect.objectContaining({ allowPluginBle: true }) }),
    );

    // The administrator turns it off; reconnects of the same bridge keep it off.
    await service.updateReader(4, { allowPluginBle: false }, false);
    await service.updateReaderFirmware(4, firmware(false));
    await service.updateReaderFirmware(4, firmware(false));
    expect(reader.allowPluginBle).toBe(false);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('refuses to assign any resource to a BLE Bridge', async () => {
    const { service, reader, readers } = setup();
    reader.firmware.capabilities.nfc = false;

    await expect(service.updateReader(4, { connectedResourceIds: [1] }, false)).rejects.toThrow(
      'This reader is a Bluetooth bridge and cannot serve resources',
    );
    expect(readers.edits).toEqual([]);
    await service.updateReader(4, { connectedResourceIds: [] }, false);
    expect(readers.edits).toEqual([{ id: 4, edit: { resourceIds: [] } }]);
  });

  it('normalizes crash report metrics and avoids symbolication when no dump is provided', async () => {
    const { service, reports, symbolication } = setup();
    const report = await service.createCrashReport(4, {
      resetReason: 'panic',
      heapFreeBytes: 123.9,
      largestFreeBlockBytes: NaN,
      uptimeBeforeResetMs: Infinity,
    } as never);
    expect(report).toMatchObject({
      heapFreeBytes: 123,
      largestFreeBlockBytes: null,
      uptimeBeforeResetMs: null,
      coredump: null,
      coredumpSize: null,
      symbolicationStatus: null,
    });
    expect(reports.reports[0]).toMatchObject({ attractapId: 4, rebootReason: null, wsState: null });
    expect(symbolication.symbolicate).not.toHaveBeenCalled();
  });
  it('symbolicates the binary dump but omits its bytes from the response', async () => {
    const { service, symbolication, reports } = setup();
    const report = await service.createCrashReport(4, {
      resetReason: 'panic',
      coredumpBase64: Buffer.from('dump').toString('base64'),
      rebootReason: 'watchdog',
      firmwareVersion: '1.0',
      wsState: 'connected',
      wifiState: 'online',
    } as never);
    expect(symbolication.symbolicate).toHaveBeenCalledWith(Buffer.from('dump'), { variant: 'standard' });
    expect(report).toMatchObject({
      coredump: null,
      coredumpSize: 4,
      symbolicationStatus: 'completed',
      symbolizedBacktrace: 'task: main',
    });
    expect(reports.symbolications).toEqual([
      { id: 7, result: expect.objectContaining({ coredumpBuildId: 'build', symbolicationStatus: 'completed' }) },
    ]);
  });
  it('records a failed symbolication on the report', async () => {
    const { service, symbolication, reports } = setup();
    symbolication.symbolicate.mockRejectedValue(new Error('no elf'));
    const report = await service.createCrashReport(4, {
      resetReason: 'panic',
      coredumpBase64: Buffer.from('dump').toString('base64'),
    } as never);
    expect(report).toMatchObject({ symbolicationStatus: 'failed', symbolizedBacktrace: 'no elf' });
    expect(reports.symbolications).toEqual([
      { id: 7, result: { symbolicationStatus: 'failed', symbolizedBacktrace: 'no elf' } },
    ]);
  });
  it('looks up installed and server firmware while listing crash reports', async () => {
    const { service, firmware, readers } = setup();
    expect(await service.getCrashReportsForReader(4)).toEqual([]);
    expect(firmware.getFirmwareDefinition).toHaveBeenCalledWith('Reader', 'standard');
    readers.readers.delete(4);
    firmware.getFirmwareDefinition.mockClear();
    expect(await service.getCrashReportsForReader(99)).toEqual([]);
    expect(firmware.getFirmwareDefinition).not.toHaveBeenCalled();
  });
  it('serves a coredump only when one is stored', async () => {
    const { service, reports } = setup();
    expect(await service.getCrashReportCoredump(4, 7)).toBeNull();
    await service.createCrashReport(4, {
      resetReason: 'panic',
      coredumpBase64: Buffer.from('dump').toString('base64'),
    } as never);
    reports.reports[0].coredump = Buffer.from('dump');
    expect(await service.getCrashReportCoredump(4, 7)).toEqual({
      filename: 'reader-4-crash-7.coredump',
      coredump: Buffer.from('dump'),
    });
  });
  it('persists the plugin BLE opt-in only when it is given', async () => {
    const { service, readers } = setup();
    await service.updateReader(4, { name: 'Kept' }, false);
    expect(readers.edits[readers.edits.length - 1].edit).not.toHaveProperty('allowPluginBle');
    const enabled = await service.updateReader(4, { allowPluginBle: true }, false);
    expect(enabled.allowPluginBle).toBe(true);
    expect(readers.edits[readers.edits.length - 1].edit).toMatchObject({ allowPluginBle: true });
    const disabled = await service.updateReader(4, { allowPluginBle: false }, false);
    expect(disabled.allowPluginBle).toBe(false);
  });
  it('keeps the plugin BLE opt-in when other reader fields change', async () => {
    const { service, readers, reader, events } = setup();
    reader.allowPluginBle = true;
    const renamed = await service.updateReader(4, { name: 'Renamed' });
    expect(renamed.allowPluginBle).toBe(true);
    expect(events.emit).toHaveBeenLastCalledWith(
      ReaderUpdatedEvent.EVENT_NAME,
      expect.objectContaining({ reader: expect.objectContaining({ allowPluginBle: true }) }),
    );
    await service.updateReader(4, { ledBrightness: 5, connectedResourceIds: [1] });
    expect(readers.edits.every(({ edit }) => !('allowPluginBle' in edit))).toBe(true);
    await service.updateReaderFirmware(4, { ...reader.firmware, version: '2.0' });
    expect(reader.allowPluginBle).toBe(true);
  });
  it('marks a report as awaiting the announced chunked coredump', async () => {
    const { service, reports, symbolication } = setup();
    const report = await service.createCrashReport(4, { resetReason: 'PANIC', coredumpSize: 43776 } as never, {
      size: 43776,
      crc32: 0xdeadbeef,
    });
    expect(report).toMatchObject({
      coredumpStatus: 'awaiting',
      coredumpExpectedSize: 43776,
      coredumpExpectedCrc32: 0xdeadbeef,
      coredumpSize: null,
      symbolicationStatus: null,
    });
    expect(reports.reports[0].coredump).toBeNull();
    expect(symbolication.symbolicate).not.toHaveBeenCalled();
  });
  it('records a refused coredump as rejected with its announced size', async () => {
    const { service, symbolication } = setup();
    const report = await service.createCrashReport(4, { resetReason: 'PANIC', coredumpSize: 140000 } as never, null, {
      size: 140000,
    });
    expect(report).toMatchObject({
      coredumpStatus: 'rejected',
      coredumpExpectedSize: 140000,
      coredumpExpectedCrc32: null,
      coredumpSize: null,
    });
    expect(symbolication.symbolicate).not.toHaveBeenCalled();
  });
  it('keeps an inline coredump stored even when a size is announced as well', async () => {
    const { service } = setup();
    const report = await service.createCrashReport(
      4,
      { resetReason: 'PANIC', coredumpBase64: Buffer.from('dump').toString('base64') } as never,
      { size: 4, crc32: 1 },
    );
    expect(report).toMatchObject({ coredumpStatus: 'stored', coredumpSize: 4, coredumpExpectedSize: null });
  });
  it('stores a verified chunked coredump only on a report that awaits one, then symbolicates it', async () => {
    const { service, reports, symbolication } = setup();
    const dump = Buffer.alloc(43776, 7);
    const report = { id: 7, attractapId: 4, coredumpStatus: 'awaiting' } as never;
    expect(await service.storeUploadedCoredump(report, dump)).toBe(true);
    expect(reports.storedCoredumps).toEqual([{ id: 7, attractapId: 4, coredump: dump }]);
    expect(symbolication.symbolicate).toHaveBeenCalledWith(dump, { variant: 'standard' });
    expect(report).toMatchObject({ coredumpStatus: 'stored', coredumpSize: 43776, symbolicationStatus: 'completed' });

    reports.storeAwaitedResult = false;
    symbolication.symbolicate.mockClear();
    expect(await service.storeUploadedCoredump({ id: 8, attractapId: 4 } as never, dump)).toBe(false);
    expect(symbolication.symbolicate).not.toHaveBeenCalled();
  });
  it('finds a crash report only for the reader that owns it', async () => {
    const { service } = setup();
    await service.createCrashReport(4, { resetReason: 'PANIC' } as never);
    expect(await service.findCrashReportOfReader(7, 5)).toBeNull();
    expect(await service.findCrashReportOfReader(7, 4)).toMatchObject({ id: 7, attractapId: 4 });
  });
  it('finds the newest report of the reader that still awaits exactly the announced dump', async () => {
    const { service, reports } = setup();
    const announced = { size: 43776, crc32: 0xdeadbeef };
    await service.createCrashReport(4, { resetReason: 'PANIC' } as never, announced);
    reports.reports.push({ ...reports.reports[0], id: 9 });
    expect((await service.findAwaitingCrashReport(4, announced))?.id).toBe(9);
    expect(await service.findAwaitingCrashReport(4, { ...announced, crc32: 1 })).toBeNull();
    expect(await service.findAwaitingCrashReport(5, announced)).toBeNull();
  });
  it(`symbolicates at most ${SYMBOLICATION_CONCURRENCY} coredumps at once, inline and uploaded alike`, async () => {
    const { service, reports, symbolication } = setup();
    const running: Array<() => void> = [];
    symbolication.symbolicate.mockImplementation(
      () =>
        new Promise((resolve) => running.push(() => resolve({ buildId: 'build', status: 'success', backtrace: 'bt' }))),
    );
    const settle = () => new Promise(setImmediate);
    const dump = Buffer.from('dump');

    const done = [
      service.createCrashReport(4, { resetReason: 'PANIC', coredumpBase64: dump.toString('base64') } as never),
      service.storeUploadedCoredump({ id: 8, attractapId: 4 } as never, dump),
      service.storeUploadedCoredump({ id: 9, attractapId: 4 } as never, dump),
    ];
    await settle();
    expect(symbolication.symbolicate).toHaveBeenCalledTimes(2);

    running.shift()?.();
    await settle();
    expect(symbolication.symbolicate).toHaveBeenCalledTimes(3);
    running.splice(0).forEach((finish) => finish());
    await Promise.all(done);
    expect(reports.symbolications).toContainEqual({
      id: 9,
      result: expect.objectContaining({ symbolicationStatus: 'success' }),
    });
  });
  it('frees the symbolication slot when symbolication fails', async () => {
    const { service, symbolication } = setup();
    symbolication.symbolicate.mockRejectedValue(new Error('gdb crashed'));
    jest.spyOn(service['logger'], 'error').mockImplementation(() => undefined);
    for (const id of [1, 2, 3]) {
      await service.storeUploadedCoredump({ id, attractapId: 4 } as never, Buffer.from('dump'));
    }
    expect(symbolication.symbolicate).toHaveBeenCalledTimes(3);
  });
});
