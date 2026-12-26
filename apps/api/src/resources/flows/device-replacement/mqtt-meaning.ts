// What the definition of an MQTT device says beyond its description, and whether it means the same on another device.
// Equal keys and a match by hand say nothing about that: `contact` can be true for closed on one and for open on the
// other.
import type {
  MqttDeviceAction,
  MqttDeviceDefinition,
  MqttDeviceEvent,
  MqttDeviceState,
} from '@attraccess/application-models';
import type { DeviceAction, DeviceDescription, DeviceEvent, DeviceState } from '@attraccess/plugins-backend-sdk';
import { readingOf } from '../../../devices/custom/model/state-value';
import { healthRuleOf, type Config } from '../../../devices/model/node-config';
import { mainWritten, writtenBy } from './mqtt-message';
import { conflict } from './node-conflict';

/** What the MQTT device makes of a text the other device sends. */
const readAs = (state: MqttDeviceState, text: string) =>
  readingOf({ ...state, path: null }, text, { observedAt: null }).value;

/** On and off have to be the same texts on both. */
export function sameOnAndOff(source: MqttDeviceState, target: DeviceState): void {
  const { onValue, offValue } = target;
  if (source.type !== 'boolean' || onValue === undefined || offValue === undefined) return;
  if (readAs(source, onValue) === true && readAs(source, offValue) === false) return;
  conflict(
    'state_differs',
    `"${target.name.en}" of the replacement device means something else by on and off, such as open and closed the other way round.`,
    `„${target.name.de}“ des Ersatzgeräts meint mit Ein und Aus etwas anderes, zum Beispiel Offen und Geschlossen vertauscht.`,
  );
}

/** Without a unit, a factor makes the numbers a scale of the MQTT device's own. */
export function sameFactor(source: MqttDeviceState, target: DeviceState): void {
  if (source.type !== 'number' || source.unit || source.factor === null || source.factor === 1) return;
  conflict(
    'state_differs',
    `"${target.name.en}" of the replacement device may count on another scale: the MQTT device multiplies its value.`,
    `„${target.name.de}“ des Ersatzgeräts zählt vielleicht auf einer anderen Skala: Das MQTT-Gerät multipliziert seinen Wert.`,
  );
}

/** An event for one message must not become one for every message. `filtered`: the node asks for one kind of it. */
export function sameMessage({ match }: MqttDeviceEvent, target: DeviceEvent, filtered: boolean): void {
  if (!match || filtered || !target.filters?.length) return;
  conflict(
    'filter_missing',
    `The MQTT device only counts the message "${match.value}", "${target.name.en}" of the replacement device counts every kind. Choose one kind of it.`,
    `Beim MQTT-Gerät zählt nur die Nachricht „${match.value}“, bei „${target.name.de}“ des Ersatzgeräts jede Art. Wählen Sie eine Art davon.`,
  );
}

/** The message must not set more than the action of the other device does. */
export function sameRequest(source: MqttDeviceAction, target: DeviceAction, address: string | undefined): void {
  const all = writtenBy(source, address);
  const more = all ? mainWritten(all).others : [];
  if (!more.length) return;
  const names = more.map(({ property }) => property).join(', ');
  conflict(
    'message_more',
    `The MQTT message also sets ${names}, "${target.name.en}" of the replacement device does not.`,
    `Die MQTT-Nachricht setzt auch ${names}, „${target.name.de}“ des Ersatzgeräts nicht.`,
  );
}

/** The step must not wait for a health the other device never reports. */
export function sameHealth(source: MqttDeviceDefinition, target: DeviceDescription, data: Config): void {
  const rule = healthRuleOf(data);
  if (!rule) return;
  const wants = (state: 'stale' | 'sleeping' | 'unreachable') => rule.states === null || rule.states.has(state);
  const goesStale = source.states.length > 0 && source.states.every((state) => state.source.staleAfterMinutes !== null);
  if (goesStale && wants('stale'))
    conflict(
      'health_differs',
      'The step also starts when the MQTT device is "Outdated", which the replacement device never is. Take it out of the step, or empty "Outdated after" on the MQTT device.',
      'Der Schritt startet auch, wenn das MQTT-Gerät „Veraltet“ ist. Das wird das Ersatzgerät nie. Nehmen Sie es aus dem Schritt, oder leeren Sie „Veraltet nach“ beim MQTT-Gerät.',
    );
  if (source.availability && target.sleeps && wants('unreachable') && !wants('sleeping'))
    conflict(
      'health_differs',
      'The replacement device runs on a battery: without news it is "Asleep", not "Not reachable", and the step does not start. Add "Asleep" to the step, or change the flow by hand.',
      'Das Ersatzgerät läuft mit Batterie: Ohne Nachricht ist es „Im Ruhezustand“, nicht „Nicht erreichbar“, und der Schritt startet nicht. Ergänzen Sie „Im Ruhezustand“ im Schritt, oder ändern Sie den Flow von Hand.',
    );
}
