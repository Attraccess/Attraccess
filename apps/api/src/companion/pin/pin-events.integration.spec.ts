// What people do with the PIN of a PC or iPad ends up in the audit log: once, in order, and without anything about the
// PIN itself.
import { Logger } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import {
  BOTH_CAMERAS,
  PinAuditRig,
  pinEvent,
  wrongPin,
} from '../../database/adapters/companion/pin-audit-rig.test-fixture';
import { happenedAt, PIN_EVENTS_PER_HOUR } from './pin-events.service';

jest.mock('bcrypt', () => {
  const actual = jest.requireActual<typeof bcrypt>('bcrypt');
  return { ...actual, genSalt: jest.fn(() => actual.genSalt(4)) };
});
jest.setTimeout(120_000);

describe('PIN events', () => {
  let rig: PinAuditRig;
  const start = async (nodes = 1) => (rig = await PinAuditRig.create(nodes));
  afterEach(async () => {
    jest.restoreAllMocks();
    await rig.close();
  });

  it.each([
    ['pin_entered', true, 'succeeded', { purpose: 'override' }],
    ['pin_entered', false, 'failed', { purpose: 'quit', wrongTries: 3 }],
    ['pin_opened', true, 'succeeded', {}],
    ['pin_opened', false, 'failed', {}],
    ['pin_handed_back', true, 'succeeded', {}],
    ['pin_changed', true, 'succeeded', {}],
    ['set_up_again', true, 'succeeded', {}],
    ['pin_quit', true, 'succeeded', {}],
  ])('records %s (%s) once, of nobody in particular', async (kind, succeeded, outcome, details) => {
    await start();
    const pc = await rig.device('linux');
    const event = pinEvent(kind, { succeeded, ...details });

    expect(await pc.report(event)).toEqual({ id: event.id, status: 'recorded', photos: false });
    expect(await pc.report(event)).toEqual({ id: event.id, status: 'recorded', photos: false });

    const entries = await rig.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      domain: 'administration',
      operationId: event.id,
      outcome,
      actorId: null,
      authenticationMethod: null,
      subjectType: 'device',
      details: { provider: 'companion', deviceId: String(pc.id), ...details },
    });
    expect(entries[0].action).toBe(kind === 'set_up_again' ? 'device.set_up_again' : `device.${kind}`);
    expect(entries[0].details.deviceName).toEqual(expect.any(String));
  });

  it('keeps nothing an app says about the PIN itself', async () => {
    await start();
    const warned = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const pc = await rig.device('linux');
    const secret = { pin: '4711-secret', pinLength: 11, hash: 'scrypt:secret' };
    const event = wrongPin({ ...secret, purpose: 'settings' });
    expect(await pc.report(event)).toMatchObject({ status: 'recorded' });
    // Refused as a whole, and logged without what it held.
    expect(await pc.report(wrongPin({ ...secret, wrongTries: 'secret' }))).toMatchObject({ status: 'ignored' });

    expect(warned).toHaveBeenCalled();
    const everything = JSON.stringify([
      await rig.entries(),
      await rig.source.query('SELECT * FROM "companion_pin_event"'),
      warned.mock.calls,
      pc.received('COMPANION_PIN_EVENT_ANSWER'),
    ]);
    expect(everything).not.toMatch(/secret|4711|pinLength|scrypt/);
  });

  it('tells an app at the sign-in that it takes these events, and a PC nothing about photos', async () => {
    await start();
    const pc = await rig.device('linux');
    expect(pc.received('COMPANION_AUTHENTICATED')[0]).toMatchObject({ pinEvents: true });
    expect(pc.received('COMPANION_AUTHENTICATED')[0]).not.toHaveProperty('pinPhotos');
    const ipad = await rig.device('ipados');
    expect(ipad.received('COMPANION_AUTHENTICATED')[0]).toMatchObject({
      pinPhotos: { allowed: true, recorded: true, chosen: null, notice: true },
    });
  });

  it('gives one entry to an event that two API nodes get at once', async () => {
    await start(2);
    const pc = await rig.device('linux');
    const twins = [await rig.reconnect(pc, 'linux', rig.nodes[0]), await rig.reconnect(pc, 'linux', rig.nodes[1])];
    const events = Array.from({ length: 10 }, () => wrongPin());

    const answers = await Promise.all(events.flatMap((event) => twins.map((client) => client.report(event))));

    expect(new Set(answers.map(({ status }) => status))).toEqual(new Set(['recorded']));
    const entries = await rig.entries('device.pin_entered');
    expect(entries.map(({ operationId }) => operationId).sort()).toEqual(events.map(({ id }) => id).sort());
  });

  it('says that nothing is recorded, also of what was off only while the event waited', async () => {
    await start();
    const pc = await rig.device('linux');
    await rig.set('enabled', false);
    expect(await pc.report(wrongPin())).toMatchObject({ status: 'ignored' });
    await rig.set('enabled', true);
    await rig.set('domains', ['identity']);
    expect(await pc.report(wrongPin())).toMatchObject({ status: 'ignored' });
    expect(await rig.entries()).toEqual([]);
    expect(await rig.source.query('SELECT * FROM "companion_pin_event"')).toEqual([]);
  });

  it('wants an event again when the audit log could not take it, and records it then', async () => {
    await start();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const pc = await rig.device('linux');
    const event = wrongPin();
    jest.spyOn(rig.nodes[0].audit, 'record').mockResolvedValueOnce({ status: 'unavailable' });
    expect(await pc.report(event)).toMatchObject({ status: 'later' });
    expect(await pc.report(event)).toMatchObject({ status: 'recorded' });
    expect(await rig.entries()).toHaveLength(1);
  });

  it('takes null for what an app leaves out', async () => {
    await start();
    const ipad = await rig.device('ipados');
    const event = wrongPin({
      wrongTries: null,
      purpose: null,
      lost: null,
      cameras: [{ camera: 'front', problem: null }],
    });
    expect(await ipad.report(event)).toMatchObject({ status: 'recorded' });
    expect(await ipad.report(wrongPin({ cameras: null }))).toMatchObject({ status: 'recorded' });
    expect((await rig.entries('device.pin_entered'))[0].details).not.toHaveProperty('wrongTries');
  });

  it('answers what it cannot understand, so that it does not come again for ever', async () => {
    await start();
    const pc = await rig.device('linux');
    expect(await pc.report(pinEvent('something_new'))).toMatchObject({ status: 'ignored' });
    expect(await rig.entries()).toEqual([]);
  });

  it('does not record that somebody quit the app of an iPad, which has no such thing', async () => {
    await start();
    const ipad = await rig.device('ipados');
    expect(await ipad.report(pinEvent('pin_quit'))).toMatchObject({ status: 'ignored' });
    expect(await rig.entries()).toEqual([]);
  });

  it('takes an ID only from the device that used it first', async () => {
    await start();
    const [one, other] = [await rig.device('linux'), await rig.device('linux')];
    const event = wrongPin();
    expect(await one.report(event)).toMatchObject({ status: 'recorded' });
    expect(await other.report(event)).toMatchObject({ status: 'ignored' });
    expect(await rig.entries()).toHaveLength(1);
  });

  it.each([
    ['of one device', PIN_EVENTS_PER_HOUR.perDevice, 0],
    ['of all devices', PIN_EVENTS_PER_HOUR.total, 1000],
  ])('takes no more than the limit %s within an hour, whatever the app does', async (_, count, otherDevice) => {
    await start();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const pc = await rig.device('linux');
    await rig.source.query(
      `INSERT INTO "companion_pin_event" ("operationId", "deviceId", "recordedAt")
       SELECT gen_random_uuid(), $1, now() FROM generate_series(1, $2)`,
      [pc.id + otherDevice, count],
    );
    const event = wrongPin();
    expect(await pc.report(event)).toMatchObject({ status: 'later' });
    await rig.source.query(`UPDATE "companion_pin_event" SET "recordedAt" = now() - interval '61 minutes'`);
    expect(await pc.report(event)).toMatchObject({ status: 'recorded' });
  });

  it('says how many entries are missing, and ignores cameras of a PC', async () => {
    await start();
    const pc = await rig.device('linux');
    expect(await pc.report(wrongPin({ lost: 12, cameras: BOTH_CAMERAS }))).toMatchObject({ photos: false });
    expect((await rig.entries())[0].details).toMatchObject({ entriesLost: 12 });
    expect(await rig.photos()).toEqual([]);
  });

  describe('the time of an event', () => {
    const now = Date.parse('2027-01-10T12:00:00.000Z');
    const minutes = (count: number) => count * 60_000;

    it.each([
      ['a right clock', { happenedAt: now - minutes(30), sentAt: now }, '2027-01-10T11:30:00.000Z'],
      [
        'a clock that is two years behind',
        { happenedAt: now - minutes(1_051_200 + 30), sentAt: now - minutes(1_051_200) },
        '2027-01-10T11:30:00.000Z',
      ],
      [
        'a clock that is a day ahead',
        { happenedAt: now + minutes(1440 - 5), sentAt: now + minutes(1440) },
        '2027-01-10T11:55:00.000Z',
      ],
      [
        'a message that was on its way for a minute',
        { happenedAt: now - minutes(31), sentAt: now - minutes(1) },
        '2027-01-10T11:29:00.000Z',
      ],
      ['a clock that was set back since', { happenedAt: now + minutes(90), sentAt: now }, '2027-01-10T12:00:00.000Z'],
      ['a clock that started in 1970', { happenedAt: 1_000, sentAt: now }, undefined],
    ])('is right with %s', async (_, event, expected) => {
      await start();
      expect(happenedAt(event, now)).toBe(expected);
    });

    it('is kept next to the time it arrived', async () => {
      await start();
      const pc = await rig.device('linux');
      const sentAt = Date.now();
      await pc.report({ ...wrongPin(), id: randomUUID(), happenedAt: sentAt - minutes(120), sentAt });
      const [entry] = await rig.entries();
      const delay = entry.at.getTime() - Date.parse(String(entry.details.happenedAt));
      expect(delay / minutes(1)).toBeCloseTo(120, 0);
    });
  });
});
