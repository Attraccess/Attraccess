// Covers: they move, so their actions warn, take longer and count once the cover is seen to move.
import type { DeviceArgument } from '@attraccess/plugins-backend-sdk';
import { action, addFixed, addState, any, changed, MOVE_TIMEOUT_SECONDS, same, type Built, type Leaf } from './build';
import { ACCESS, accessOf, valuesOf } from './leaves';
import type { ActionBinding, Expectation } from './model';
import { text as words } from './names';

type NumberArgument = Extract<DeviceArgument, { type: 'number' }>;

const guard = {
  text: words(
    'The cover moves. Check that nothing is in the way.',
    'Der Antrieb bewegt sich. Prüfen Sie, dass nichts im Weg ist.',
  ),
};

/**
 * A cover that says where it is confirms by that: its position changes, or it is at that end already. Its `state` may
 * only repeat what is cached, so there it has to change. Without a position the `state` is all there is.
 */
function reached(property: string, value: string, position: string | null, end: number): Expectation[] {
  if (!position) return [{ property, matches: same(value) }];
  return [
    { property: position, matches: (raw, before) => raw === end || (typeof raw === 'number' && changed(raw, before)) },
    { property, matches: (raw, before) => raw === value && changed(raw, before) },
  ];
}

/** `position` is the property that says where the cover is; null when it does not say. */
export function coverState(leaf: Leaf, built: Built, position: string | null): void {
  const { expose, property } = leaf;
  addState(built, leaf, 'state', expose);
  if (!(accessOf(expose) & ACCESS.settable)) return;
  const values = valuesOf(expose);
  const moves = { guard, timeoutSeconds: MOVE_TIMEOUT_SECONDS };
  if (values.includes('OPEN')) {
    const open = action('open', words('Open', 'Öffnen'), moves);
    addFixed(built, leaf, open, 'OPEN', reached(property, 'OPEN', position, 100));
  }
  if (values.includes('CLOSE')) {
    const close = action('close', words('Close', 'Schließen'), moves);
    addFixed(built, leaf, close, 'CLOSE', reached(property, 'CLOSE', position, 0));
  }
  if (values.includes('STOP')) {
    // Where it stops cannot be known, so any report of it counts.
    addFixed(built, leaf, action('stop', words('Stop', 'Anhalten'), { guard }), 'STOP', [
      { property, matches: any },
      { property: position ?? property, matches: any },
    ]);
  }
}

/** The unit follows the label, so what the numbers mean is said below the field, not in its name. */
function positionArgument(argument: NumberArgument): NumberArgument {
  const slider = { ...argument, control: 'position' as const };
  if (argument.key !== 'position') return slider;
  return {
    ...slider,
    name: words('Position', 'Position'),
    description: words('0 % closed, 100 % open', '0 % geschlossen, 100 % offen'),
  };
}

/** `position` and `tilt` of a cover move it: their actions warn, take longer and ask for a position. */
export function moving(entry: ActionBinding): ActionBinding {
  const key = entry.action.key;
  return {
    ...entry,
    action: {
      ...entry.action,
      name: key === 'position' ? words('Move to position', 'Auf Position fahren') : words('Tilt', 'Neigen'),
      guard,
      timeoutSeconds: MOVE_TIMEOUT_SECONDS,
      arguments: entry.action.arguments?.map((argument) =>
        argument.type === 'number' ? positionArgument(argument) : argument,
      ),
    },
  };
}
