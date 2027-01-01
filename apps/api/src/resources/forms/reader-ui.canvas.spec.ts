import { toWireTree } from '../../attractap/websockets/handlers/ui/ui-slot-builder';
import { needsTabs, validatePluginScreen } from './reader-ui-screen.validation';
import { validateSlotUpdate } from './reader-ui.validation';

const TABS = [
  { id: 'tab-print', text: 'Print', symbol: 'print' },
  { id: 'tab-heat', text: 'Heat', symbol: 'heat', selected: true },
];
const BOX = { box: [0, 0, 100, 54] };

const check = (shapes: unknown[], extra: Record<string, unknown> = {}) =>
  validatePluginScreen({
    key: 'heat',
    title: 'Printer',
    tabs: TABS,
    body: toWireTree({ t: 'canvas', shapes }),
    ...extra,
  });
const verdict = (result: ReturnType<typeof validatePluginScreen>) => (result.ok ? 'accept' : result.reason);

describe('canvas of a plugin screen', () => {
  it('goes to the reader packed, without what is not set', () => {
    const result = check([
      { ...BOX, fill: 'primary', text: 'Load', style: 'small', align: 'right', color: '#FF8800', id: 'load', value: 2 },
      { line: [0, 0, 10, 20], color: 'border', width: 3, disabled: false, wrap: undefined },
      { sector: [50, 50, 10, 40, 45, 135], fill: 'surface', id: 'move', disabled: true, evil: 1 },
    ]);
    expect(result.ok && result.value.content.body).toEqual({
      t: 'canvas',
      s: [
        { b: [0, 0, 100, 54], f: 6, x: 'Load', z: 2, h: 2, c: '#FF8800', i: 'load', v: 2 },
        { l: [0, 0, 10, 20], c: 3, g: 3 },
        { a: [50, 50, 10, 40, 45, 135], f: 1, i: 'move', d: 1 },
      ],
    });
    expect(result.ok && needsTabs(result.value)).toBe(true);
  });

  it('keeps tabs, state and header button', () => {
    const result = check([BOX], {
      status: { text: 'Ready', tone: 'success' },
      headerButton: { id: 'light', symbol: 'light', selected: true },
    });
    expect(result.ok && result.value.content).toMatchObject({
      tabs: TABS,
      status: { text: 'Ready', tone: 'success' },
      headerButton: { id: 'light', symbol: 'light', selected: true },
    });
  });

  it.each<[string, unknown, string]>([
    ['no place', { fill: 'primary' }, 'invalid-shape'],
    ['two places', { ...BOX, line: [0, 0, 1, 1] }, 'invalid-shape'],
    ['a point outside', { box: [0, 0, 481, 10] }, 'invalid-shape'],
    ['half a point', { line: [0, 0, 1, 1, 2] }, 'invalid-shape'],
    ['a sector inside out', { sector: [50, 50, 40, 10, 0, 90] }, 'invalid-shape'],
    ['an unknown colour', { ...BOX, fill: 'pink' }, 'bad-enum'],
    ['an unknown symbol', { ...BOX, symbol: 'cat' }, 'bad-enum'],
    ['an id of the host', { ...BOX, id: '_back' }, 'bad-id'],
    ['a long text', { ...BOX, text: 'x'.repeat(400) }, 'text-too-long'],
    ['not a shape', 7, 'invalid-shape'],
  ])('refuses %s', (_name, shape, reason) => {
    expect(verdict(check([shape]))).toBe(reason);
  });

  it('refuses none and too many shapes', () => {
    expect(verdict(check([]))).toBe('invalid-shape');
    expect(verdict(check(Array.from({ length: 73 }, () => BOX)))).toBe('too-many-nodes');
  });

  it('is the whole body of a screen with tabs, and nothing else', () => {
    const canvas = toWireTree({ t: 'canvas', shapes: [BOX] });
    expect(verdict(check([BOX], { tabs: undefined }))).toBe('invalid-shape');
    expect(verdict(check([BOX], { body: { t: 'col', c: [canvas] } }))).toBe('invalid-shape');
    expect(verdict(check([BOX], { actions: [{ t: 'button', id: 'go', text: 'Go' }] }))).toBe('invalid-shape');
    expect(
      validateSlotUpdate({ slot: 'resource.details.header', resourceId: 1, owner: 'x', key: 'y', tree: canvas }).ok,
    ).toBe(false);
  });

  it('refuses wrong tabs', () => {
    expect(verdict(check([BOX], { tabs: [] }))).toBe('invalid-shape');
    expect(verdict(check([BOX], { tabs: Array(5).fill(TABS[0]) }))).toBe('too-many-nodes');
    expect(verdict(check([BOX], { tabs: [{ ...TABS[0], symbol: 'cat' }] }))).toBe('bad-enum');
    expect(verdict(check([BOX], { tabs: [{ ...TABS[0], text: 'Far too long a word' }] }))).toBe('text-too-long');
  });
});
