// What the definition of an MQTT device says beyond its description, and whether it means the same on another device.
// Equal keys and a match by hand say nothing about that: `contact` can be true for closed on one and for open on the
// other, and an action called "on" can send OFF.
import type {
  MqttDeviceAction,
  MqttDeviceDefinition,
  MqttDeviceEvent,
  MqttDeviceState,
} from '@attraccess/application-models';
import type {
  DeviceAction,
  DeviceDescription,
  DeviceEvent,
  DeviceMqttState,
  DeviceMqttWrite,
  DeviceState,
} from '@attraccess/plugins-backend-sdk';
import { readingOf } from '../../../devices/custom/model/state-value';
import { healthRuleOf, type Config } from '../../../devices/model/node-config';
import { fieldAt, writtenBy, type MqttOrigin, type Written } from './mqtt-message';
import { conflict } from './node-conflict';

const stateDiffers = ({ name }: DeviceState, en: string, de: string) =>
  conflict('state_differs', `"${name.en}" of the replacement device ${en}.`, `„${name.de}“ des Ersatzgeräts ${de}.`);

/** On and off have to be the same texts on both. */
function sameOnAndOff(source: MqttDeviceState, target: DeviceState, { onValue, offValue }: DeviceMqttState): void {
  if (source.type !== 'boolean' || onValue === undefined || offValue === undefined) return;
  const readAs = (text: string) => readingOf({ ...source, path: null }, text, { observedAt: null }).value;
  if (readAs(onValue) === true && readAs(offValue) === false) return;
  stateDiffers(
    target,
    'means something else by on and off, such as open and closed the other way round',
    'meint mit Ein und Aus etwas anderes, zum Beispiel Offen und Geschlossen vertauscht',
  );
}

/** Factors are written by hand, such as 0.39 for 100/254. */
const TOLERANCE = 0.01;
const isFactor = (factor: number, wanted: number | null): boolean =>
  wanted !== null && Math.abs(factor - wanted) <= Math.abs(wanted) * TOLERANCE;

const otherScale = (target: DeviceState) =>
  stateDiffers(
    target,
    'counts on another scale than the MQTT device',
    'zählt auf einer anderen Skala als das MQTT-Gerät',
  );

/** The MQTT device must read the same field in the same way. */
export function sameValue(source: MqttDeviceState, target: DeviceState, origin: MqttOrigin): void {
  const { mqtt } = target;
  const isSameField = mqtt !== undefined && fieldAt(source.source.topic, source.path, origin) === mqtt.property;
  if (origin.own && !isSameField)
    stateDiffers(target, 'is another value than the MQTT device reads', 'ist ein anderer Wert als der des MQTT-Geräts');
  if (mqtt) sameOnAndOff(source, target, mqtt);
  const factor = source.factor ?? 1;
  if (source.type === 'number') {
    // Of another field only a unit says what the numbers are.
    if (isSameField ? !isFactor(factor, mqtt.factor === undefined ? 1 : mqtt.factor) : !source.unit && factor !== 1)
      otherScale(target);
  }
  if (source.type === 'enum' && isSameField && source.options.some(({ value, match }) => value !== match.trim()))
    stateDiffers(target, 'uses other names for its values', 'nennt seine Werte anders');
}

/** Values that stop counting on the MQTT device, and never do on the other one. For steps that look at one. */
export function sameLifetime(source: MqttDeviceState, target: DeviceDescription, definition: MqttDeviceDefinition) {
  if (source.source.staleAfterMinutes !== null)
    conflict(
      'value_expires',
      `The MQTT device forgets "${source.name}" when it is outdated, the replacement device keeps the last value. Empty "Outdated after" on the MQTT device if that is fine, then check again.`,
      `Das MQTT-Gerät vergisst „${source.name}“, wenn der Wert veraltet ist, das Ersatzgerät behält den letzten Wert. Leeren Sie „Veraltet nach“ beim MQTT-Gerät, wenn das in Ordnung ist, und prüfen Sie erneut.`,
    );
  if (definition.availability && target.sleeps)
    conflict(
      'value_expires',
      `The MQTT device forgets "${source.name}" while it is offline. The replacement device runs on a battery and keeps the last value. Remove the availability from the MQTT device if that is fine, then check again.`,
      `Das MQTT-Gerät vergisst „${source.name}“, solange es offline ist. Das Ersatzgerät läuft mit Batterie und behält den letzten Wert. Entfernen Sie die Verfügbarkeit beim MQTT-Gerät, wenn das in Ordnung ist, und prüfen Sie erneut.`,
    );
}

/** The field of an event's data that says which message it was. */
export const ACTION_FIELD = 'action';

/** Whether an MQTT event listens to the gestures of a device, not to all its messages. */
export function hearsGestures({ topic, match }: MqttDeviceEvent, origin: MqttOrigin): boolean {
  return fieldAt(topic, match?.path ?? null, origin) === ACTION_FIELD;
}

/** Whether it is about a value: of a field that holds one, or every message of a topic that values are read from. */
export function isReport({ topic, match }: MqttDeviceEvent, origin: MqttOrigin): boolean {
  if (!match) return origin.definition.states.some(({ source }) => source.topic === topic);
  const field = fieldAt(topic, match.path, origin);
  return field !== null && origin.fields.has(field);
}

const eventDiffers = ({ name }: DeviceEvent) =>
  conflict(
    'event_differs',
    `"${name.en}" of the replacement device happens at another moment than the MQTT event.`,
    `„${name.de}“ des Ersatzgeräts geschieht zu einem anderen Zeitpunkt als das MQTT-Ereignis.`,
  );

/** An event for one message must not become one for every message or for another one. `chosen`: the kinds asked for. */
export function sameMessage(
  source: MqttDeviceEvent,
  target: DeviceEvent,
  chosen: Readonly<Record<string, string>>,
  origin: MqttOrigin,
): void {
  const { match } = source;
  const kind = chosen[ACTION_FIELD];
  const isGesture = hearsGestures(source, origin);
  if (!isGesture && (origin.own || isReport(source, origin))) eventDiffers(target);
  if (!match) {
    if (isGesture && Object.keys(chosen).length) eventDiffers(target);
    return;
  }
  if (target.filters?.length && !Object.keys(chosen).length)
    conflict(
      'filter_missing',
      `The MQTT device only counts the message "${match.value}", "${target.name.en}" of the replacement device counts every kind. Choose one kind of it.`,
      `Beim MQTT-Gerät zählt nur die Nachricht „${match.value}“, bei „${target.name.de}“ des Ersatzgeräts jede Art. Wählen Sie eine Art davon.`,
    );
  const isKnown = target.filters?.some(({ options }) => options?.some(({ value }) => value === match.value));
  if ((origin.own || (isGesture && isKnown)) && kind !== match.value) eventDiffers(target);
}

const isSwitch = (property: string) => /^state(_|$)/.test(property);
const OPPOSITES = [
  ['on', 'off', 'toggle'],
  ['open', 'close', 'stop'],
  ['lock', 'unlock'],
];

const messageDiffers = ({ name }: DeviceAction) =>
  conflict(
    'message_differs',
    `"${name.en}" of the replacement device does something else than the MQTT message.`,
    `„${name.de}“ des Ersatzgeräts tut etwas anderes als die MQTT-Nachricht.`,
  );

function setsMore({ name }: DeviceAction, more: readonly Written[]): void {
  const fields = more.map(({ property }) => property).join(', ');
  conflict(
    'message_more',
    `The MQTT message also sets ${fields}, "${name.en}" of the replacement device does not.`,
    `Die MQTT-Nachricht setzt auch ${fields}, „${name.de}“ des Ersatzgeräts nicht.`,
  );
}

/** Whether one field gets the same from both. */
function sameField(
  written: Written,
  write: DeviceMqttWrite,
  target: DeviceAction,
  names: Readonly<Record<string, string>>,
) {
  if (written.argument === undefined) {
    if (write.argument !== undefined)
      conflict(
        'argument_differs',
        `The MQTT message always sets ${written.property} to "${written.value}", "${target.name.en}" of the replacement device asks for the value in the step. Change this step by hand.`,
        `Die MQTT-Nachricht setzt ${written.property} immer auf „${written.value}“, „${target.name.de}“ des Ersatzgeräts erwartet den Wert im Schritt. Ändern Sie diesen Schritt von Hand.`,
      );
    if (written.value.toLowerCase() !== write.value?.toLowerCase()) messageDiffers(target);
    return;
  }
  if (write.argument === undefined || (names[written.argument] ?? written.argument) !== write.argument)
    messageDiffers(target);
  // The MQTT device sends what it is given as it is.
  if (isFactor(1, write.factor === undefined ? 1 : write.factor)) return;
  const name = target.arguments?.find(({ key }) => key === write.argument)?.name ?? target.name;
  conflict(
    'argument_differs',
    `The replacement device counts "${name.en}" on another scale than the MQTT message, such as percent instead of 0 to 254. Change this step by hand.`,
    `Das Ersatzgerät zählt „${name.de}“ auf einer anderen Skala als die MQTT-Nachricht, zum Beispiel Prozent statt 0 bis 254. Ändern Sie diesen Schritt von Hand.`,
  );
}

/**
 * Of a device under other topics: a message that names the same fields talks the same language and has to say the same.
 * Any other one is what a person says it is, unless it is the plain opposite.
 */
function noContradiction(
  source: MqttDeviceAction,
  target: DeviceAction,
  names: Readonly<Record<string, string>>,
  all: readonly Written[],
): void {
  const sets = target.mqtt ?? [];
  // The only switch of one device can be one of several channels of the other.
  const fieldOf = ({ property }: Written) =>
    sets.find((write) => write.property === property) ??
    (property === 'state' ? sets.find((write) => isSwitch(write.property)) : undefined);
  const more = all.filter((written) => !fieldOf(written));
  for (const written of all) {
    const same = fieldOf(written);
    if (same) sameField(written, same, target, names);
  }
  if (more.length && (more.length < all.length || more.some(({ property }) => isSwitch(property))))
    setsMore(target, more);
  const word = (all.find(({ property }) => isSwitch(property))?.value ?? source.request.payload).trim().toLowerCase();
  const fixed = sets.find(({ property, implied }) => isSwitch(property) && !implied)?.value?.toLowerCase();
  if (fixed && word !== fixed && OPPOSITES.some((words) => words.includes(word) && words.includes(fixed)))
    messageDiffers(target);
}

/**
 * The message has to set what the action of the other device sets: no more, no less and nothing else. `names`: what the
 * arguments are called there.
 */
export function sameRequest(
  source: MqttDeviceAction,
  target: DeviceAction,
  names: Readonly<Record<string, string>>,
  origin: MqttOrigin,
): void {
  const all = writtenBy(source, origin);
  if (!origin.own) return noContradiction(source, target, names, all ?? []);
  const sets = target.mqtt;
  if (!all || !sets)
    return conflict(
      'message_unclear',
      `Nobody can tell whether "${target.name.en}" of the replacement device does what the MQTT message does. Change this step by hand.`,
      `Ob „${target.name.de}“ des Ersatzgeräts dasselbe tut wie die MQTT-Nachricht, lässt sich nicht feststellen. Ändern Sie diesen Schritt von Hand.`,
    );
  const known = all.filter(({ property }) => sets.some((write) => write.property === property));
  const more = all.filter((written) => !known.includes(written));
  if (!known.some(({ property }) => sets.some((write) => write.property === property && !write.implied)))
    messageDiffers(target);
  for (const written of known)
    sameField(written, sets.find(({ property }) => property === written.property) as DeviceMqttWrite, target, names);
  if (more.length) setsMore(target, more);
  const given = source.arguments.map(({ key }) => names[key] ?? key);
  const isLeftOut = ({ property, argument, implied }: DeviceMqttWrite) =>
    !implied &&
    !known.some((written) => written.property === property) &&
    (argument === undefined || given.includes(argument));
  if (sets.some(isLeftOut)) messageDiffers(target);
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
