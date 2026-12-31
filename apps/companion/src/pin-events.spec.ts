import type { CompanionPinEventDto } from '@attraccess/companion-ws-client';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_EVENTS, PinEvents, SEND_PAUSE_MS } from './pin-events';

const OWNER = 'https://workspace.test|4';
const wrong = (wrongTries = 1) => ({ kind: 'pin_entered', succeeded: false, purpose: 'settings', wrongTries }) as const;
const changed = { kind: 'pin_changed', succeeded: true } as const;

describe('PIN events of a PC', () => {
  let directory: string;
  let file: string;
  let sent: CompanionPinEventDto[];
  const start = (owner = OWNER) => {
    const events = new PinEvents(
      () => file,
      (event) => sent.push(event),
    );
    events.open(owner);
    return events;
  };
  const stored = () => JSON.parse(readFileSync(file, 'utf8')).events;
  const pass = (ms = SEND_PAUSE_MS) => jest.advanceTimersByTime(ms);
  const answer = (events: PinEvents, status = 'recorded') =>
    events.answered({ id: sent.at(-1)?.id ?? '', status, photos: false });

  beforeEach(() => {
    jest.useFakeTimers({ now: Date.parse('2027-01-10T12:00:00Z') });
    directory = mkdtempSync(join(tmpdir(), 'pin-events-'));
    file = join(directory, 'pin-events.json');
    sent = [];
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    rmSync(directory, { recursive: true });
  });

  it('is in a file of this user before anything is sent', () => {
    const events = start();
    events.record(wrong());
    expect(sent).toEqual([]);
    expect(stored()).toEqual([
      { ...wrong(), id: expect.stringMatching(/^[0-9a-f-]{36}$/), happenedAt: Date.parse('2027-01-10T12:00:00Z') },
    ]);
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it('sends one after the other, in order, slowly, and with what its clock says now', () => {
    const events = start();
    events.record(wrong(1));
    events.record(wrong(2));
    pass(60_000);
    events.start();
    pass(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ wrongTries: 1, happenedAt: Date.now() - 60_000, sentAt: Date.now() });
    answer(events);
    expect(sent).toHaveLength(1);
    pass();
    expect(sent.map(({ wrongTries }) => wrongTries)).toEqual([1, 2]);
    answer(events, 'ignored');
    expect(stored()).toEqual([]);
    pass(60_000);
    expect(sent).toHaveLength(2);
  });

  it('sends an event again with the same ID after a lost answer, a restart and a server that has no time', () => {
    const events = start();
    events.record(changed);
    events.start();
    pass(0);
    pass(10_000);
    expect(sent).toHaveLength(2);
    answer(events, 'later');
    pass(59_000);
    expect(sent).toHaveLength(2);
    pass(1_000);
    expect(sent).toHaveLength(3);
    events.stop();
    const again = start();
    pass(60_000);
    expect(sent).toHaveLength(3);
    again.start();
    pass(0);
    expect(new Set(sent.map(({ id }) => id)).size).toBe(1);
    expect(sent).toHaveLength(4);
  });

  it('ignores an answer to something else', () => {
    const events = start();
    events.record(changed);
    events.start();
    pass(0);
    events.answered({ id: 'other', status: 'recorded', photos: false });
    expect(events.unsent).toBe(1);
  });

  it('gives up the oldest wrong PINs first when it is full, and says how many', () => {
    const events = start();
    events.record(changed);
    for (let tries = 1; tries <= MAX_EVENTS + 2; tries += 1) events.record(wrong(tries));
    expect(stored()).toHaveLength(MAX_EVENTS);
    expect(stored().slice(0, 3)).toEqual([
      expect.objectContaining(changed),
      expect.objectContaining({ wrongTries: 4, lost: 3 }),
      expect.not.objectContaining({ lost: expect.anything() }),
    ]);
  });

  it('does not give up the event it is just sending', () => {
    const events = start();
    events.record(wrong(1));
    events.start();
    pass(0);
    for (let tries = 2; tries <= MAX_EVENTS + 1; tries += 1) events.record(wrong(tries));
    answer(events);
    expect(stored()[0]).toMatchObject({ wrongTries: 3, lost: 1 });
  });

  it('never sends events to another server or as another device', () => {
    start().record(changed);
    const other = start('https://other.test|4');
    expect(existsSync(file)).toBe(false);
    other.start();
    pass(60_000);
    expect(sent).toEqual([]);
  });

  it('records nothing before the registration and keeps nothing after it', () => {
    const events = new PinEvents(
      () => file,
      (event) => sent.push(event),
    );
    events.record(changed);
    expect(existsSync(file)).toBe(false);
    events.open(OWNER);
    events.record(changed);
    events.forget();
    expect(existsSync(file)).toBe(false);
    expect(events.unsent).toBe(0);
  });

  it('starts anew after a broken file, and works without a disk', () => {
    writeFileSync(file, '{"owner":');
    expect(start().unsent).toBe(0);
    file = join(directory, 'missing', 'pin-events.json');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const events = start();
    events.record(changed);
    expect(warn).toHaveBeenCalledWith(expect.any(String), 'ENOENT');
    events.start();
    pass(0);
    expect(sent).toHaveLength(1);
  });

  it('waits for the last answer, but not longer than it is told', async () => {
    const events = start();
    expect(await events.flush(1000)).toBe(true);
    events.record(changed);
    expect(await events.flush(1000)).toBe(false); // offline: at once
    events.start();
    pass(0);
    const slow = events.flush(1000);
    pass(1000);
    expect(await slow).toBe(false);
    const quick = events.flush(1000);
    answer(events);
    expect(await quick).toBe(true);
  });
});
