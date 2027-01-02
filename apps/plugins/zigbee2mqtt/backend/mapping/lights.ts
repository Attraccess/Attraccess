// Brightness, color temperature and color of a light, in the units people use.
import { action, addAction, changed, pushState, readable, same, type Built, type Leaf } from './build';
import { nearColor } from './color';
import { ACCESS, accessOf } from './leaves';
import { nameOf, text as words } from './names';

/** Brightness in percent: Zigbee2MQTT counts to 254. */
export function brightness({ expose, part, property }: Leaf, built: Built): void {
  const full = typeof expose['value_max'] === 'number' && expose['value_max'] > 0 ? expose['value_max'] : 254;
  const percent = (raw: unknown) => (typeof raw === 'number' ? Math.round((raw / full) * 100) : null);
  const name = nameOf('brightness', 'Brightness');
  const shape = { key: 'brightness', name, type: 'number' as const, unit: '%', min: 0, max: 100 };
  if (accessOf(expose) & ACCESS.published) {
    pushState(built, {
      part,
      property,
      decode: percent,
      reads: { factor: 100 / full },
      state: { ...shape, ...readable(expose) },
    });
  }
  if (!(accessOf(expose) & ACCESS.settable)) return;
  addAction(built, {
    part,
    action: action('brightness', words('Set brightness', 'Helligkeit einstellen'), {
      arguments: [{ ...shape, min: 1, step: 1, required: true, control: 'slider' }],
      sets: [
        { state: 'brightness', argument: 'brightness' },
        // Zigbee2MQTT switches the light on with it.
        { state: 'on', value: true },
      ],
    }),
    sets: [
      { property, argument: 'brightness', factor: full / 100 },
      // The brightness of `state_l1` is `brightness_l1`.
      { property: property.replace('brightness', 'state'), value: 'ON', implied: true },
    ],
    command: (args) => {
      const raw = Math.round((Number(args['brightness']) / 100) * full);
      return { payload: { [property]: raw }, expect: [{ property, matches: same(raw) }] };
    },
  });
}

/** A light rounds to what it can show. */
const nearMired = (sent: number, raw: unknown): boolean =>
  typeof raw === 'number' && Math.abs(raw - sent) <= Math.max(5, sent * 0.03);

/** Kelvin here, mired on the wire. */
export function colorTemperature({ expose, part, property }: Leaf, built: Built): void {
  const kelvin = (mired: unknown) => (typeof mired === 'number' && mired > 0 ? Math.round(1_000_000 / mired) : null);
  const min = kelvin(expose['value_max']) ?? 2000;
  const max = kelvin(expose['value_min']) ?? 6500;
  const shape = { key: 'color_temp', name: nameOf('color_temp', ''), type: 'number' as const, unit: 'K', min, max };
  if (accessOf(expose) & ACCESS.published) {
    pushState(built, {
      part,
      property,
      decode: kelvin,
      reads: { factor: null },
      state: { ...shape, ...readable(expose) },
    });
  }
  if (!(accessOf(expose) & ACCESS.settable)) return;
  addAction(built, {
    part,
    action: action('color_temp', words('Set color temperature', 'Farbtemperatur einstellen'), {
      arguments: [{ ...shape, required: true, control: 'colorTemperature' }],
      // A light shows a white tone or a color, never both.
      sets: [
        { state: 'color_temp', argument: 'color_temp' },
        { state: 'color', value: null },
      ],
    }),
    sets: [{ property, argument: 'color_temp', factor: null }],
    command: (args) => {
      const value = Number(args['color_temp']);
      if (!(value > 0)) return 'argument_invalid';
      const mired = Math.round(1_000_000 / value);
      const matches = (raw: unknown, before: unknown) => nearMired(mired, raw) || changed(raw, before);
      return { payload: { [property]: mired }, expect: [{ property, matches }] };
    },
  });
}

export function color({ expose, part, property }: Leaf, built: Built): void {
  if (!(accessOf(expose) & ACCESS.settable)) return;
  addAction(built, {
    part,
    action: action('color', words('Set color', 'Farbe einstellen'), {
      arguments: [{ key: 'color', name: nameOf('color', ''), type: 'color', required: true }],
      // `color` is no state of the light: it reports the nearest color it can show.
      sets: [
        { state: 'color', argument: 'color' },
        { state: 'color_temp', value: null },
      ],
    }),
    sets: [{ property: `${property}.hex`, argument: 'color' }],
    command: (args) => {
      const hex = String(args['color']);
      if (!/^#[0-9a-f]{6}$/i.test(hex)) return 'argument_invalid';
      // The light reports the nearest color it can show, which may be far from the one that was sent.
      const matches = (raw: unknown, before: unknown) => nearColor(hex, raw) || changed(raw, before);
      return { payload: { [property]: { hex } }, expect: [{ property, matches }] };
    },
  });
}
