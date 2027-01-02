// What is on or off, and what is locked or not.
import type { DeviceText } from '@attraccess/plugins-backend-sdk';
import { action, addFixed, addState, changed, same, type Built, type Leaf } from './build';
import { ACCESS, accessOf } from './leaves';
import { humanized, nameOf, ON_OFF, text as words } from './names';

const LOCK_GUARD = { text: words('This changes a real lock.', 'Dies betätigt ein echtes Schloss.') };

interface SwitchTexts {
  state: DeviceText;
  on: DeviceText;
  off: DeviceText;
  toggle: DeviceText;
}

const PLAIN: SwitchTexts = {
  state: nameOf('on', ''),
  on: words('Turn on', 'Einschalten'),
  off: words('Turn off', 'Ausschalten'),
  toggle: words('Toggle', 'Umschalten'),
};

const textsOf = (name: DeviceText): SwitchTexts => ({
  state: name,
  on: words(`Turn on: ${name.en}`, `${name.de} einschalten`),
  off: words(`Turn off: ${name.en}`, `${name.de} ausschalten`),
  toggle: words(`Toggle: ${name.en}`, `${name.de} umschalten`),
});

/**
 * Zigbee2MQTT calls every switch `state`, also the fan of a light and the window detection of a thermostat. Only the
 * property tells them apart, so one that is not `state` has keys and names of its own.
 */
export function switchState(leaf: Leaf, built: Built): void {
  const { expose, property, plainProperty } = leaf;
  const main = plainProperty === 'state';
  const texts = main ? PLAIN : textsOf(nameOf(plainProperty, humanized(plainProperty)));
  const keyOf = (key: string) => (main ? key : `${plainProperty}_${key}`);
  const state = main ? 'on' : plainProperty;
  addState(built, leaf, state, expose, { name: texts.state, options: ON_OFF });
  if (!(accessOf(expose) & ACCESS.settable)) return;
  const on = expose['value_on'] ?? 'ON';
  const off = expose['value_off'] ?? 'OFF';
  addFixed(built, leaf, action(keyOf('on'), texts.on, { sets: [{ state, value: true }] }), on, [
    { property, matches: same(on) },
  ]);
  addFixed(built, leaf, action(keyOf('off'), texts.off, { sets: [{ state, value: false }] }), off, [
    { property, matches: same(off) },
  ]);
  // Zigbee2MQTT refuses it for a device that does not name it.
  const toggle = expose['value_toggle'];
  if (typeof toggle !== 'string') return;
  addFixed(built, leaf, action(keyOf('toggle'), texts.toggle), toggle, [{ property, matches: changed }]);
}

export function lockState(leaf: Leaf, built: Built): void {
  const { expose, property } = leaf;
  const locked = expose['value_on'] ?? 'LOCK';
  const unlocked = expose['value_off'] ?? 'UNLOCK';
  addState(built, leaf, 'locked', { ...expose, value_on: locked, value_off: unlocked });
  if (!(accessOf(expose) & ACCESS.settable)) return;
  const guard = LOCK_GUARD;
  addFixed(built, leaf, action('lock', words('Lock', 'Verriegeln'), { guard }), locked, [
    { property, matches: same(locked) },
  ]);
  addFixed(built, leaf, action('unlock', words('Unlock', 'Entriegeln'), { guard }), unlocked, [
    { property, matches: same(unlocked) },
  ]);
}
