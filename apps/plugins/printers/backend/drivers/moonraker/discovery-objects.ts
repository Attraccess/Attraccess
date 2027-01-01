// Which printer objects, power devices and webcams the driver uses.
import { asText } from '../shared/values';
import type { LightSource, PowerDevice } from './api-types';
import { isChangerObject } from './changer';

const FIXED = ['print_stats', 'virtual_sdcard', 'display_status', 'heater_bed', 'toolhead', 'pause_resume'];
const LIGHT_NAME = /light|lamp|(^|[_ -])leds?($|[_ \d-])/i;
const PIN_NAME = /^[A-Za-z0-9_-]+$/;

/** The objects to subscribe to out of those the printer has loaded. */
export function wantedObjects(loaded: string[]): Record<string, null> {
  const wanted = loaded.filter(
    (name) =>
      FIXED.includes(name) ||
      isChangerObject(name) ||
      /^extruder\d*$/.test(name) ||
      /^(temperature_sensor|heater_generic|temperature_fan) .*chamber/i.test(name) ||
      (name.startsWith('output_pin ') && LIGHT_NAME.test(name.slice('output_pin '.length))),
  );
  return Object.fromEntries(wanted.map((name) => [name, null]));
}

/** A power device named like a light, else an `output_pin` named like one. */
export function lightSource(devices: PowerDevice[], loaded: string[]): LightSource | null {
  for (const device of devices) {
    const name = asText(device.device, 80);
    if (name && LIGHT_NAME.test(name)) return { kind: 'power', name };
  }
  for (const object of loaded) {
    const name = object.startsWith('output_pin ') ? object.slice('output_pin '.length) : null;
    if (name && PIN_NAME.test(name) && LIGHT_NAME.test(name)) return { kind: 'pin', name };
  }
  return null;
}
