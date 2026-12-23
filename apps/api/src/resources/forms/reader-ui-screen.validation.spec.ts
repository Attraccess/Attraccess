import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { READER_UI_SLOTS } from '@attraccess/plugins-backend-sdk';
import { validatePluginScreen } from './reader-ui-screen.validation';
import { validateSlotUpdate } from './reader-ui.validation';

/** The firmware's own tests read the same files. */
const FIXTURE_DIR = join(__dirname, '../../../../../apps/attractap/firmware/tests/ui-fixtures/screens');

interface Fixture {
  name: string;
  kind: 'slot-update' | 'screen';
  verdict: string;
  payload: Record<string, unknown>;
}

const fixtures = readdirSync(FIXTURE_DIR)
  .filter((file) => file.endsWith('.json'))
  .sort()
  .map((file) => JSON.parse(readFileSync(join(FIXTURE_DIR, file), 'utf8')) as Fixture);

// Ids and revisions are made by the host, so there is nothing to check in what a plugin returns.
const HOST_FIELDS = ['screen-id', 'no-revision'];

describe('plugin screen fixtures', () => {
  it('finds accepted and refused ones', () => {
    expect(fixtures.filter((fixture) => fixture.verdict === 'accept').length).toBeGreaterThan(20);
    expect(fixtures.filter((fixture) => fixture.verdict !== 'accept').length).toBeGreaterThan(20);
  });

  it.each(
    fixtures.filter(({ name }) => !HOST_FIELDS.some((field) => name.endsWith(field))).map((f) => [f.name, f] as const),
  )('server and reader agree on %s', (_name, { kind, payload, verdict }) => {
    const result =
      kind === 'slot-update' ? validateSlotUpdate(payload) : validatePluginScreen({ key: 'x', ...payload });
    expect(result.ok ? 'accept' : `reject:${result.reason}`).toBe(verdict);
  });
});

describe('timeline drag', () => {
  const bar = (extra: Record<string, unknown>) =>
    validatePluginScreen({
      key: 'time',
      title: 'Reserve',
      body: {
        t: 'timeline',
        id: 'bar',
        spanMinutes: 720,
        cells: 'f'.repeat(48),
        selected: [60, 120],
        ticks: [{ at: 0, label: '08:00' }],
        legend: [{ kind: 'free', label: 'Free' }],
        ...extra,
      },
    });
  const dragOf = (result: ReturnType<typeof validatePluginScreen>) =>
    result.ok ? (result.value.content.body as { drag?: string }).drag : `reject:${result.reason}`;

  it.each(['move', 'end'])('keeps drag %s', (drag) => {
    expect(dragOf(bar({ drag }))).toBe(drag);
  });

  it('leaves drag out when the plugin does', () => {
    expect(dragOf(bar({}))).toBeUndefined();
  });

  it.each(['resize', 1, null, ''])('refuses drag %p', (drag) => {
    expect(dragOf(bar({ drag }))).toBe('reject:bad-enum');
  });
});

describe('validatePluginScreen', () => {
  const screen = (extra: Record<string, unknown> = {}) => ({
    key: 'first',
    title: 'Reserve',
    body: { t: 'text', text: 'Pick a time' },
    ...extra,
  });

  it('returns only known fields, sanitized, and keeps the state apart', () => {
    const result = validatePluginScreen(
      screen({
        title: 'Reserve …',
        body: { t: 'text', text: '10:00–11:00', style: 'display', align: 'center', tone: 'primary', evil: 1 },
        actions: [{ t: 'button', id: 'go', text: 'Go', onclick: 'x' }],
        state: { a: 1 },
        evil: 1,
      }),
    );
    expect(result).toEqual({
      ok: true,
      value: {
        key: 'first',
        back: 'close',
        state: { a: 1 },
        content: {
          title: 'Reserve ...',
          body: { t: 'text', text: '10:00-11:00', style: 'display', align: 'center', tone: 'primary' },
          actions: [{ t: 'button', id: 'go', text: 'Go' }],
        },
      },
    });
  });

  it.each([
    ['bad-id', { key: 'Not valid' }],
    ['bad-id', { actions: [{ t: 'button', id: '_back', text: 'Back' }] }],
    ['core-string-spoof', { title: 'Access granted' }],
    ['core-string-spoof', { actions: [{ t: 'button', id: 'go', text: 'In use' }] }],
    ['payload-too-large', { state: 'x'.repeat(4100) }],
    [
      'payload-too-large',
      { body: { t: 'col', c: Array.from({ length: 20 }, () => ({ t: 'text', text: 'x'.repeat(160) })) } },
    ],
  ])('rejects with %s', (reason, extra) => {
    expect(validatePluginScreen(screen(extra))).toEqual({ ok: false, reason });
  });

  it('keeps buttons and large texts out of the other slots', () => {
    const update = (slot: string, tree: unknown) =>
      validateSlotUpdate({ resourceId: 1, slot, revision: 1, owner: 'p', key: 'k', serverNowMs: 1, tree });
    const button = { t: 'button', id: 'go', text: 'Go' };
    expect(update(READER_UI_SLOTS.RESOURCE_DETAILS_BODY, button)).toEqual({ ok: false, reason: 'button-in-slot' });
    expect(update(READER_UI_SLOTS.RESOURCE_DETAILS_ACTIONS, button).ok).toBe(true);
    expect(update(READER_UI_SLOTS.RESOURCE_DETAILS_ACTIONS, { t: 'text', text: 'x', style: 'display' })).toEqual({
      ok: false,
      reason: 'bad-enum',
    });
  });
});
