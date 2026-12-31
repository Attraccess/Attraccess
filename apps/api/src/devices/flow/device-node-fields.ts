// The settings of the device nodes as the flow editor shows them: JSON schema properties with English and German texts,
// built from what a provider says about a device.
import type {
  DeviceAction,
  DeviceArgument,
  DeviceEvent,
  DeviceOption,
  DeviceState,
  DeviceText,
} from '@attraccess/plugins-backend-sdk';
import { isCustomDeviceProvider } from '@attraccess/application-models';
import {
  ARGUMENT_PREFIX,
  conditionChoices,
  DEFAULT_LABEL,
  FILTER_PREFIX,
  HEALTH_CHOICES,
  startChoices,
  startWhenOf,
  WAIT_SECONDS,
  type ConditionKind,
  type Config,
  type HealthChoice,
  type StartWhen,
} from '../model/node-config';
import type { DeviceNodeKind } from './device-node-kind';

export type Property = Record<string, unknown>;
export type Fields = { properties: Record<string, Property>; required: string[] };

export const titled = (text: DeviceText) => ({ title: text.en, translations: { de: { title: text.de } } });
export const described = (title: DeviceText, description: DeviceText) => ({
  title: title.en,
  description: description.en,
  translations: { de: { title: title.de, description: description.de } },
});

export const DEVICE: DeviceText = { en: 'Device', de: 'Gerät' };
export const PART: DeviceText = { en: 'Part', de: 'Teil' };
export const PARTS: DeviceText = { en: 'Parts', de: 'Teile' };
export const STATE: DeviceText = { en: 'State', de: 'Zustand' };
export const EVENT: DeviceText = { en: 'Event', de: 'Ereignis' };
export const ACTION: DeviceText = { en: 'Action', de: 'Aktion' };
export const CONDITION: DeviceText = { en: 'Condition', de: 'Bedingung' };
export const START_WHEN: DeviceText = { en: 'Start when', de: 'Starten bei' };
export const READ_FROM: DeviceText = { en: 'Read from', de: 'Lesen von' };
export const ANY_CHANGE: DeviceText = { en: 'Any change', de: 'Jede Änderung' };
const ANY: DeviceText = { en: 'Any', de: 'Beliebig' };

export const READ_FROM_TEXTS = {
  device: { en: 'Device, now', de: 'Gerät, jetzt' },
  last: { en: 'Last known value', de: 'Letzter bekannter Wert' },
} as const;

export const START_WHEN_TEXTS: Record<StartWhen, DeviceText> = {
  any: ANY_CHANGE,
  becomes: { en: 'Becomes', de: 'Wechselt zu' },
  above: { en: 'Rises above limit', de: 'Steigt über Grenze' },
  below: { en: 'Falls below limit', de: 'Fällt unter Grenze' },
};
export const CONDITION_TEXTS: Record<ConditionKind, DeviceText> = {
  equals: { en: 'Equals', de: 'Ist gleich' },
  above: { en: 'Above', de: 'Über' },
  below: { en: 'Below', de: 'Unter' },
};
export const HEALTH_TEXTS: Record<HealthChoice, DeviceText> = {
  reachable: { en: 'Reachable', de: 'Erreichbar' },
  sleeping: { en: 'Asleep, or iPad app not open', de: 'Im Ruhezustand oder iPad-App nicht geöffnet' },
  stale: { en: 'Outdated', de: 'Veraltet' },
  unreachable: { en: 'Not reachable', de: 'Nicht erreichbar' },
  faulted: { en: 'Fault', de: 'Störung' },
};

const ON_OFF: readonly DeviceOption[] = [
  { value: 'true', name: { en: 'On', de: 'Ein' } },
  { value: 'false', name: { en: 'Off', de: 'Aus' } },
];

/** The choices of a state: its own, or on and off for a boolean without names of its own. */
export const optionsOf = (state: DeviceState): readonly DeviceOption[] =>
  state.options?.length ? state.options : state.type === 'boolean' ? ON_OFF : [];

export const choicesOf = (options: readonly DeviceOption[]) =>
  options.map(({ value, name }) => ({ const: value, ...titled(name) }));

const unitOf = (unit: string | null | undefined) => (unit ? { unit } : {});

/** A setting the editor keeps but does not show. */
export const hidden = (details: Property = {}): Property => ({ hidden: true, ...details });

export const notice = (status: 'info' | 'warning', title: DeviceText, description: DeviceText): Property => ({
  type: 'string',
  readOnly: true,
  controlKind: 'notice',
  noticeStatus: status,
  ...described(title, description),
});

/** What later steps find under the result name of each kind. */
const RESULT_TEXTS: Readonly<Record<DeviceNodeKind, DeviceText>> = {
  changed: { en: 'the new value', de: 'den neuen Wert' },
  event: { en: 'the event', de: 'das Ereignis' },
  health: { en: 'the new health', de: 'den neuen Zustand' },
  read: { en: 'the value read', de: 'den gelesenen Wert' },
  wait: { en: 'the outcome of the wait', de: 'das Ergebnis des Wartens' },
  control: { en: 'the outcome of the action', de: 'das Ergebnis der Aktion' },
};

export const labelProperty = (kind: DeviceNodeKind): Property => ({
  type: 'string',
  default: DEFAULT_LABEL,
  advanced: true,
  ...described(
    { en: 'Name of the result', de: 'Name des Ergebnisses' },
    {
      en: `Later steps find ${RESULT_TEXTS[kind].en} under this name. Use different names when a flow works with several devices.`,
      de: `Spätere Schritte finden ${RESULT_TEXTS[kind].de} unter diesem Namen. Verwenden Sie verschiedene Namen, wenn ein Flow mit mehreren Geräten arbeitet.`,
    },
  ),
});

export const failureBehaviorProperty = (): Property => ({
  type: 'string',
  advanced: true,
  ...titled({ en: 'On failure', de: 'Bei Fehler' }),
  oneOf: [
    { const: 'fail-flow', ...titled({ en: 'Fail flow', de: 'Flow abbrechen' }) },
    { const: 'failure-output', ...titled({ en: 'Use failure output', de: 'Fehlerausgang nutzen' }) },
    { const: 'log-and-continue', ...titled({ en: 'Log and continue', de: 'Protokollieren und weiter' }) },
  ],
  default: 'fail-flow',
});

// --- states ----------------------------------------------------------------------------------------

function rangeText({ unit, min, max }: DeviceState, text: DeviceText): DeviceText {
  if (unit || min === undefined || max === undefined) return text;
  return { en: `${text.en} From ${min} to ${max}.`.trim(), de: `${text.de} Von ${min} bis ${max}.`.trim() };
}

const limitProperty = (state: DeviceState, title: DeviceText, description: DeviceText): Property => ({
  type: 'number',
  ...described(title, rangeText(state, description)),
  ...unitOf(state.unit),
});

const equalsProperty = (state: DeviceState): Property => ({
  type: 'string',
  ...titled({ en: 'Value to reach', de: 'Zielwert' }),
  ...(state.type === 'text' ? {} : { oneOf: choicesOf(optionsOf(state)) }),
});

/** The fields of the state changed node for the chosen state. */
export function startFields(config: Config, state: DeviceState): Fields {
  const when = startWhenOf(config, state);
  const unit = unitOf(state.unit);
  const properties: Record<string, Property> = {
    startWhen: {
      type: 'string',
      ...titled(START_WHEN),
      oneOf: startChoices(state).map((choice) => ({ const: choice, ...titled(START_WHEN_TEXTS[choice]) })),
      default: 'any',
      refreshesSchema: true,
    },
  };
  const required = ['startWhen'];
  if (when === 'any' && state.type === 'number') {
    properties.minimumChange = {
      type: 'number',
      minimum: 0,
      default: 0,
      ...described(
        { en: 'Minimum change', de: 'Mindeständerung' },
        {
          en: 'Smaller changes start nothing. Measured from the value that last started the flow.',
          de: 'Kleinere Änderungen starten nichts. Gemessen ab dem Wert, der den Flow zuletzt gestartet hat.',
        },
      ),
      ...unit,
    };
  }
  if (when === 'becomes') {
    properties.equals = equalsProperty(state);
    required.push('equals');
  }
  if (when === 'above' || when === 'below') {
    properties.limit = limitProperty(
      state,
      { en: 'Limit', de: 'Grenze' },
      {
        en: 'The flow starts once per crossing.',
        de: `Der Flow startet einmal pro ${when === 'above' ? 'Überschreitung' : 'Unterschreitung'} der Grenze.`,
      },
    );
    required.push('limit');
    properties.hysteresis = {
      type: 'number',
      advanced: true,
      minimum: 0,
      default: 0,
      ...described(
        { en: 'Hysteresis', de: 'Hysterese' },
        {
          en: 'How far the value must go back past the limit before the flow can start again. With 0, a value that hovers around the limit can start the flow often.',
          de: 'Wie weit der Wert hinter die Grenze zurückgehen muss, bevor der Flow erneut starten kann. Bei 0 kann ein Wert, der um die Grenze pendelt, den Flow oft starten.',
        },
      ),
      ...unit,
    };
  }
  properties.minimumInterval = {
    type: 'integer',
    advanced: true,
    controlKind: 'duration',
    minimum: 0,
    default: 0,
    ...described(
      { en: 'Minimum time between two starts', de: 'Mindestzeit zwischen zwei Starts' },
      {
        en: 'With 0, every change that counts starts the flow.',
        de: 'Bei 0 startet jede Änderung, die zählt, den Flow.',
      },
    ),
  };
  properties.checkCurrent = {
    type: 'boolean',
    default: false,
    advanced: true,
    ...described(
      {
        en: 'Also check the current value after an interruption',
        de: 'Auch den aktuellen Wert nach einer Unterbrechung prüfen',
      },
      when === 'any'
        ? {
            en: 'Starts the flow once when the first value after a reconnect differs from the last known one. Not after a restart of Attraccess: the earlier value is no longer known then.',
            de: 'Startet den Flow einmal, wenn der erste Wert nach einer Neuverbindung vom zuletzt bekannten abweicht. Nicht nach einem Neustart von Attraccess: Der frühere Wert ist dann nicht mehr bekannt.',
          }
        : {
            en: 'Starts the flow once when the first value after a start of Attraccess or a reconnect meets the condition. Off: only a change seen as it happens starts the flow.',
            de: 'Startet den Flow einmal, wenn der erste Wert nach einem Start von Attraccess oder einer Neuverbindung die Bedingung erfüllt. Aus: Nur eine beobachtete Änderung startet den Flow.',
          },
    ),
  };
  return { properties, required };
}

/** The condition of a wait for a state. */
export function conditionFields(state: DeviceState): Fields {
  const isNumber = state.type === 'number';
  const choices = conditionChoices(state);
  return {
    properties: {
      condition: {
        type: 'string',
        ...titled(CONDITION),
        oneOf: choices.map((choice) => ({ const: choice, ...titled(CONDITION_TEXTS[choice]) })),
        default: choices[0],
      },
      ...(isNumber
        ? { limit: limitProperty(state, { en: 'Compare with', de: 'Vergleichswert' }, { en: '', de: '' }) }
        : { equals: equalsProperty(state) }),
    },
    required: ['condition', isNumber ? 'limit' : 'equals'],
  };
}

export const waitForProperty = (): Property => ({
  type: 'string',
  ...titled({ en: 'Wait for', de: 'Warten auf' }),
  oneOf: [
    { const: 'state', ...titled({ en: 'A state', de: 'Einen Zustand' }) },
    { const: 'event', ...titled({ en: 'An event', de: 'Ein Ereignis' }) },
  ],
  default: 'state',
  refreshesSchema: true,
});

export const timeoutFields = (): Record<string, Property> => ({
  timeout: {
    type: 'integer',
    controlKind: 'duration',
    minimum: WAIT_SECONDS.min,
    maximum: WAIT_SECONDS.max,
    default: WAIT_SECONDS.default,
    ...described(
      { en: 'Timeout', de: 'Zeitlimit' },
      {
        en: 'Whatever started this flow, such as a session start or a door, waits as well. A restart of Attraccess ends the wait.',
        de: 'Was diesen Flow gestartet hat, etwa ein Sitzungsstart oder eine Tür, wartet mit. Ein Neustart von Attraccess beendet das Warten.',
      },
    ),
  },
  onTimeout: {
    type: 'string',
    ...titled({ en: 'When the time is over', de: 'Wenn die Zeit um ist' }),
    oneOf: [
      { const: 'output', ...titled({ en: 'Continue at the timeout output', de: 'Am Ausgang für Zeitlimit weiter' }) },
      { const: 'failure', ...titled({ en: 'Count as a failure', de: 'Als Fehler werten' }) },
    ],
    default: 'output',
  },
});

export const readFromProperty = (): Property => ({
  type: 'string',
  ...described(READ_FROM, {
    en: 'Device, now: asks the device, for at most 5 seconds; without an answer the node continues at unavailable. Use it for billing. Last known value: what Attraccess already knows, also for battery devices that sleep.',
    de: 'Gerät, jetzt: fragt das Gerät, höchstens 5 Sekunden lang; ohne Antwort geht es am Ausgang für nicht verfügbar weiter. Für die Abrechnung nutzen. Letzter bekannter Wert: was Attraccess schon weiß, auch für schlafende Batteriegeräte.',
  }),
  oneOf: [
    { const: 'device', ...titled(READ_FROM_TEXTS.device) },
    { const: 'last', ...titled(READ_FROM_TEXTS.last) },
  ],
  default: 'device',
});

// --- events and health -----------------------------------------------------------------------------

/** One optional field per filter of the event. */
export function filterFields(event: DeviceEvent): Record<string, Property> {
  return Object.fromEntries(
    (event.filters ?? []).map((filter) => [
      `${FILTER_PREFIX}${filter.key}`,
      filter.type === 'choice'
        ? {
            type: 'string',
            ...titled(filter.name),
            oneOf: [{ const: '', ...titled(ANY) }, ...choicesOf(filter.options ?? [])],
            default: '',
          }
        : {
            type: filter.type === 'number' ? 'number' : 'string',
            ...described(filter.name, {
              en: 'Leave empty for any.',
              de: 'Leer lassen, wenn jeder Wert passt.',
            }),
          },
    ]),
  );
}

export const includeMissedProperty = (): Property => ({
  type: 'boolean',
  advanced: true,
  default: false,
  ...described(
    {
      en: 'Also start for events missed while disconnected',
      de: 'Auch bei Ereignissen starten, die während einer Trennung verpasst wurden',
    },
    {
      en: 'Starts the flow once for every event that happened while Attraccess could not hear the device, possibly much later.',
      de: 'Startet den Flow einmal für jedes Ereignis, das geschah, während Attraccess das Gerät nicht hören konnte, möglicherweise viel später.',
    },
  ),
});

const ignoreConnectionLossProperty = (): Property => ({
  type: 'boolean',
  default: false,
  advanced: true,
  ...described(
    {
      en: 'Ignore a lost connection to the MQTT server',
      de: 'Verbindungsverlust zum MQTT-Server ignorieren',
    },
    {
      en: 'On: only what the device says about itself counts. Off: without the MQTT server the device counts as not reachable.',
      de: 'Ein: Es zählt nur, was das Gerät selbst meldet. Aus: Ohne den MQTT-Server gilt das Gerät als nicht erreichbar.',
    },
  ),
});

export function healthFields(config: Config): Fields {
  const properties: Record<string, Property> = {
    startWhen: {
      type: 'string',
      ...titled(START_WHEN),
      oneOf: [
        { const: 'any', ...titled(ANY_CHANGE) },
        { const: 'becomes', ...titled({ en: 'Becomes one of', de: 'Wechselt zu einem von' }) },
      ],
      default: 'any',
      refreshesSchema: true,
    },
  };
  // Only the devices administrators define are heard through a connection that can be away while the device is fine.
  const connection: Record<string, Property> =
    typeof config.provider === 'string' && isCustomDeviceProvider(config.provider)
      ? { ignoreConnectionLoss: ignoreConnectionLossProperty() }
      : {};
  if (config.startWhen !== 'becomes') return { properties: { ...properties, ...connection }, required: ['startWhen'] };
  properties.states = {
    type: 'array',
    ...titled({ en: 'States', de: 'Zustände' }),
    minItems: 1,
    uniqueItems: true,
    items: {
      type: 'string',
      ...titled(STATE),
      oneOf: HEALTH_CHOICES.map((state) => ({ const: state, ...titled(HEALTH_TEXTS[state]) })),
    },
  };
  properties.checkCurrent = {
    type: 'boolean',
    default: false,
    advanced: true,
    ...described(
      {
        en: 'Also check the health found at a start of Attraccess',
        de: 'Auch den Zustand beim Start von Attraccess prüfen',
      },
      {
        en: 'Starts the flow when the first health known after a start of Attraccess is one of these states. Also after a restart or an interruption of the plugin and when the node gets another device, so the flow can start again for the same health. Off: only a change starts the flow.',
        de: 'Startet den Flow, wenn das Gerät nach einem Start von Attraccess zuerst einen dieser Zustände hat. Auch nach einem Neustart oder einer Unterbrechung des Plugins und wenn der Knoten ein anderes Gerät bekommt, der Flow kann also für denselben Zustand erneut starten. Aus: Nur ein Wechsel startet den Flow.',
      },
    ),
  };
  return { properties: { ...properties, ...connection }, required: ['startWhen', 'states'] };
}

// --- arguments -------------------------------------------------------------------------------------

/** The fields of an object that are not undefined (a JSON schema leaves an unknown bound out). */
const defined = (fields: Property): Property =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

/** What every part takes for one argument: the tightest bounds and the shared choices. */
function shared(argument: DeviceArgument, others: readonly DeviceArgument[]): DeviceArgument {
  return others.reduce<DeviceArgument>((all, other) => {
    if (all.type === 'choice' && other.type === 'choice') {
      const options = all.options.filter(({ value }) => other.options.some((option) => option.value === value));
      return { ...all, options };
    }
    if ((all.type === 'number' && other.type === 'number') || (all.type === 'duration' && other.type === 'duration')) {
      return {
        ...all,
        ...defined({
          min: tightest(Math.max, all.min, other.min),
          max: tightest(Math.min, all.max, other.max),
        }),
      };
    }
    return all;
  }, argument);
}

function tightest(pick: (a: number, b: number) => number, a: number | undefined, b: number | undefined) {
  return a === undefined ? b : b === undefined ? a : pick(a, b);
}

/** Every argument takes a template instead of a fixed value; the editor offers both. */
function argumentProperty(argument: DeviceArgument): Property {
  const base = {
    ...(argument.description ? described(argument.name, argument.description) : titled(argument.name)),
    allowsTemplate: true,
  };
  switch (argument.type) {
    case 'boolean':
      return defined({ ...base, type: 'boolean', default: argument.default });
    case 'choice':
      return defined({ ...base, type: 'string', oneOf: choicesOf(argument.options), default: argument.default });
    case 'color':
      return defined({ ...base, type: 'string', controlKind: 'color', default: argument.default ?? '#ffffff' });
    case 'duration':
      return defined({
        ...base,
        type: 'integer',
        controlKind: 'duration',
        minimum: argument.min ?? 0,
        maximum: argument.max,
        default: argument.default,
      });
    case 'number':
      return defined({
        ...base,
        type: 'number',
        controlKind: argument.control,
        minimum: argument.min,
        maximum: argument.max,
        multipleOf: argument.step,
        unit: argument.unit,
        // A slider needs a value to save: its default, else its lowest.
        default: argument.default ?? (argument.control ? argument.min : undefined),
      });
    default:
      return defined({
        ...base,
        type: 'string',
        stringVariant: argument.multiline ? 'multiline' : undefined,
        default: argument.default,
      });
  }
}

/** The fields of an action that every chosen part offers (`actions`: the action as each of them describes it). */
export function argumentFields(actions: readonly DeviceAction[]): Fields {
  const [first, ...rest] = actions;
  const properties: Record<string, Property> = {};
  const required: string[] = [];
  for (const argument of first?.arguments ?? []) {
    const others = rest.map((action) => action.arguments?.find(({ key }) => key === argument.key));
    if (others.some((other) => !other)) continue;
    const name = `${ARGUMENT_PREFIX}${argument.key}`;
    properties[name] = argumentProperty(shared(argument, others as DeviceArgument[]));
    if (argument.required) required.push(name);
  }
  return { properties, required };
}
