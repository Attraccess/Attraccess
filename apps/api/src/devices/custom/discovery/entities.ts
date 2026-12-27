// Turns one announced entity into the states and actions of an HTTP or MQTT device, with exactly the meaning it has in
// Home Assistant. What has another meaning throws an `UnsupportedError`.
import type { MqttDeviceDefinitionInput } from '@attraccess/application-models';
import { cutText } from '../cut-text';
import { isPublishTopic } from '../../../mqtt/topic-filter';
import type { Config } from './abbreviations';
import type { AnnouncedEntity } from './announcement';
import { commandMessage, haText, jsonText, placeOfTemplate } from './templates';
import { UnsupportedError, type UnsupportedReason } from './unsupported';
import { WORDS, type Language } from './words';

type State = NonNullable<MqttDeviceDefinitionInput['states']>[number];
type Action = NonNullable<MqttDeviceDefinitionInput['actions']>[number];
type Argument = NonNullable<Action['arguments']>[number];
/** What an action sets; `state` is what the key of the state ends with. */
type Sets = NonNullable<Action['sets']>;
/** The keys are still short: `''` is the entity itself. */
export interface Converted {
  states: State[];
  actions: Action[];
  /** Parts of it that were left out. */
  left: UnsupportedReason[];
}

const PLACE_OF_VALUE = '{{args.value}}';

const amount = (value: unknown, otherwise: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : otherwise;

/** Builds what one entity offers; names are the entity's own with the word for what it is or does. */
class Builder {
  readonly converted: Converted = { states: [], actions: [], left: [] };

  constructor(
    readonly config: Config,
    private readonly key: string,
    private readonly name: string | null,
    readonly words: (typeof WORDS)[Language],
  ) {}

  text(field: string, otherwise: string): string {
    const value = this.config[field];
    return value === undefined || value === null ? otherwise : haText(value);
  }

  /** The topic of a field; null when there is none. */
  topic(field: string): string | null {
    const topic = this.config[field];
    if (topic === undefined || topic === null || topic === '') return null;
    if (typeof topic !== 'string' || !isPublishTopic(topic)) throw new UnsupportedError('incomplete');
    return topic;
  }

  requiredTopic(field: string): string {
    const topic = this.topic(field);
    if (topic === null) throw new UnsupportedError('incomplete');
    return topic;
  }

  state(suffix: string, word: string, topic: string, template: unknown, value: Partial<State> & Pick<State, 'type'>) {
    const path = placeOfTemplate(template);
    if (path === null) throw new UnsupportedError('template');
    this.converted.states.push({
      key: this.key + suffix,
      name: this.label(suffix === '' ? null : word, word),
      source: { topic, qos: this.qos(), staleAfterMinutes: this.expiry() },
      path: path === '' ? null : path,
      ...value,
    });
  }

  /** On and off. A JSON `true` is the text `True` in Home Assistant and `true` here, also where `false` means on. */
  switched(suffix: string, word: string, topic: string, template: unknown, on: string, off: string) {
    const usual = on === 'True' && off === 'False';
    const [onValue, offValue] = placeOfTemplate(template) ? [jsonText(on), jsonText(off)] : [on, off];
    this.state(suffix, word, topic, template, {
      type: 'boolean',
      onValue: usual ? null : onValue,
      offValue: usual ? null : offValue,
    });
  }

  action(suffix: string, word: string, topic: string, payload: string | null, args: Argument[] = [], sets: Sets = []) {
    if (payload === null) throw new UnsupportedError('command_template');
    const retain = this.config.retain === true;
    this.converted.actions.push({
      key: `${this.key}${suffix}`,
      name: this.label(word, word),
      arguments: args,
      request: { topic, payload, qos: this.qos(), retain },
      ...(sets.length > 0 && { sets: sets.map(({ state, ...what }) => ({ state: this.stateKey(state), ...what })) }),
    });
  }

  /** The key of a state of this entity. One it does not report has the same key, so its actions still belong together. */
  private stateKey(suffix: string): string {
    return this.key + suffix;
  }

  /** Switching on and off lasts, so both can be done again after an interruption. */
  switches(command: string, on: string | null, off: string | null) {
    this.action('_on', this.words.switchOn, command, on, [], [{ state: '', value: true }]);
    this.action('_off', this.words.switchOff, command, off, [], [{ state: '', value: false }]);
  }

  private label(word: string | null, alone: string): string {
    const name = this.name === null ? alone : word === null ? this.name : `${this.name}: ${word}`;
    return cutText(name, 200);
  }

  private qos(): number {
    const { qos } = this.config;
    return qos === 1 || qos === 2 ? qos : 0;
  }

  /** In whole minutes, rounded up, so a value never counts as too old before its time. */
  private expiry(): number | null {
    const seconds = amount(this.config.expire_after, 0);
    return seconds > 0 ? Math.ceil(seconds / 60) : null;
  }
}

function switchEntity(it: Builder): void {
  const { words, config } = it;
  const [on, off] = [it.text('payload_on', 'ON'), it.text('payload_off', 'OFF')];
  const command = it.requiredTopic('command_topic');
  const state = it.topic('state_topic');
  if (state !== null) {
    it.switched('', words.on, state, config.value_template, it.text('state_on', on), it.text('state_off', off));
  }
  it.switches(command, commandMessage(config.command_template, on), commandMessage(config.command_template, off));
}

const COLORS = ['color_temp', 'hs', 'rgb', 'rgbw', 'rgbww', 'white', 'xy', 'effect'].map(
  (kind) => `${kind}_command_topic`,
);

const level = (it: Builder, key: string, scale: number): Argument => ({
  key,
  name: it.words.brightness,
  type: 'number',
  min: 0,
  max: scale,
  step: 1,
});

function lightEntity(it: Builder): void {
  const schema = it.text('schema', 'basic');
  if (schema === 'json') return jsonLight(it);
  const { words, config } = it;
  if (schema !== 'basic' || it.text('on_command_type', 'last') === 'brightness') {
    throw new UnsupportedError('light_commands');
  }
  const [on, off] = [it.text('payload_on', 'ON'), it.text('payload_off', 'OFF')];
  const command = it.requiredTopic('command_topic');
  const scale = amount(config.brightness_scale, 255);
  const [state, bright, setBright] = [
    it.topic('state_topic'),
    it.topic('brightness_state_topic'),
    it.topic('brightness_command_topic'),
  ];
  if (state !== null) it.switched('', words.on, state, config.state_value_template, on, off);
  if (bright !== null) {
    it.state('_brightness', words.brightness, bright, config.brightness_value_template, { type: 'number' });
  }
  it.switches(command, on, off);
  if (setBright !== null) {
    const payload = commandMessage(config.brightness_command_template, PLACE_OF_VALUE);
    const sets = [{ state: '_brightness', argument: 'value' }];
    it.action('_set_brightness', words.setBrightness, setBright, payload, [level(it, 'value', scale)], sets);
  }
  if (COLORS.some((field) => typeof config[field] === 'string')) it.converted.left.push('light_colors');
}

function jsonLight(it: Builder): void {
  const { words, config } = it;
  const command = it.requiredTopic('command_topic');
  const state = it.topic('state_topic');
  const modes = Array.isArray(config.supported_color_modes) ? config.supported_color_modes : [];
  const dimmable = config.brightness === true || modes.some((mode) => mode !== 'onoff');
  if (state !== null) it.switched('', words.on, state, '{{ value_json.state }}', 'ON', 'OFF');
  if (state !== null && dimmable) {
    it.state('_brightness', words.brightness, state, '{{ value_json.brightness }}', { type: 'number' });
  }
  it.switches(command, '{"state":"ON"}', '{"state":"OFF"}');
  if (dimmable) {
    const payload = `{"state":"ON","brightness":${PLACE_OF_VALUE}}`;
    const scale = amount(config.brightness_scale, 255);
    // The message switches the light on as well.
    const sets = [
      { state: '_brightness', argument: 'value' },
      { state: '', value: true },
    ];
    it.action('_set_brightness', words.setBrightness, command, payload, [level(it, 'value', scale)], sets);
  }
  if (modes.some((mode) => mode !== 'onoff' && mode !== 'brightness') || config.effect === true) {
    it.converted.left.push('light_colors');
  }
}

/** The choices of a state: what the device sends and the word for it. */
const choices = (entries: readonly (readonly [value: string, name: string, match: string])[]) =>
  entries.map(([value, name, match]) => ({ value, name: cutText(name, 200), match }));

function optionsIn(it: Builder): string[] {
  const { options } = it.config;
  const texts = Array.isArray(options) ? [...new Set(options.map(haText))] : [];
  if (texts.length === 0 || texts.some((text) => text.trim() === '' || text.length > 200)) {
    throw new UnsupportedError('incomplete');
  }
  return texts;
}

const sameChoices = (texts: readonly string[]) => choices(texts.map((text) => [text, text, text] as const));

function sensorEntity(it: Builder): void {
  const { words, config } = it;
  const topic = it.requiredTopic('state_topic');
  const unit = config.unit_of_measurement ? cutText(haText(config.unit_of_measurement), 40) : null;
  const kind = config.device_class;
  const value: Pick<State, 'type'> & Partial<State> =
    kind === 'enum'
      ? { type: 'enum', options: sameChoices(optionsIn(it)) }
      : kind === 'timestamp'
        ? { type: 'datetime' }
        : unit !== null || config.state_class
          ? { type: 'number', unit, cumulative: config.state_class === 'total_increasing' }
          : { type: 'text' };
  it.state('', words.value, topic, config.value_template, value);
}

function binarySensorEntity(it: Builder): void {
  const { config, words } = it;
  if (config.off_delay) throw new UnsupportedError('off_delay');
  const topic = it.requiredTopic('state_topic');
  it.switched('', words.on, topic, config.value_template, it.text('payload_on', 'ON'), it.text('payload_off', 'OFF'));
}

function coverEntity(it: Builder): void {
  const { words, config } = it;
  const [command, state, position, setPosition] = [
    it.topic('command_topic'),
    it.topic('state_topic'),
    it.topic('position_topic'),
    it.topic('set_position_topic'),
  ];
  const [open, closed] = [amount(config.position_open, 100), amount(config.position_closed, 0)];
  const unit = Math.min(open, closed) === 0 && Math.max(open, closed) === 100 ? '%' : null;
  if (state !== null) {
    const options = choices(
      (['open', 'opening', 'closed', 'closing', 'stopped'] as const).map(
        (key) => [key, words[key], it.text(`state_${key}`, key)] as const,
      ),
    );
    it.state('', words.state, state, config.value_template, { type: 'enum', options });
  }
  if (position !== null)
    it.state('_position', words.position, position, config.position_template, { type: 'number', unit });
  if (command !== null) {
    for (const [what, word, usual] of [
      ['open', words.openIt, 'OPEN'],
      ['close', words.closeIt, 'CLOSE'],
      ['stop', words.stopIt, 'STOP'],
    ] as const) {
      // Null says that the device cannot do it.
      if (config[`payload_${what}`] !== null) it.action(`_${what}`, word, command, it.text(`payload_${what}`, usual));
    }
  }
  if (setPosition !== null) {
    const payload = commandMessage(config.set_position_template, PLACE_OF_VALUE);
    const [min, max] = [Math.min(open, closed), Math.max(open, closed)];
    const argument: Argument = { key: 'value', name: words.position, type: 'number', min, max, step: 1, unit };
    it.action('_set_position', words.setPosition, setPosition, payload, [argument]);
  }
  if (typeof config.tilt_command_topic === 'string') it.converted.left.push('tilt');
}

function lockEntity(it: Builder): void {
  const { words, config } = it;
  if (config.code_format) throw new UnsupportedError('code');
  const command = it.requiredTopic('command_topic');
  const state = it.topic('state_topic');
  if (state !== null) {
    const options = choices(
      (['locked', 'unlocked', 'locking', 'unlocking', 'jammed'] as const).map(
        (key) => [key, words[key], it.text(`state_${key}`, key.toUpperCase())] as const,
      ),
    );
    it.state('', words.state, state, config.value_template, { type: 'enum', options });
  }
  const send = (payload: string) => commandMessage(config.command_template, payload);
  it.action('_lock', words.lockIt, command, send(it.text('payload_lock', 'LOCK')));
  it.action('_unlock', words.unlockIt, command, send(it.text('payload_unlock', 'UNLOCK')));
  if (config.payload_open) it.action('_open', words.unlatchIt, command, send(haText(config.payload_open)));
}

function numberEntity(it: Builder): void {
  const { words, config } = it;
  const command = it.requiredTopic('command_topic');
  const state = it.topic('state_topic');
  const unit = config.unit_of_measurement ? cutText(haText(config.unit_of_measurement), 40) : null;
  if (state !== null) it.state('', words.value, state, config.value_template, { type: 'number', unit });
  const [min, max, step] = [amount(config.min, 1), amount(config.max, 100), amount(config.step, 1)];
  const payload = commandMessage(config.command_template, PLACE_OF_VALUE);
  it.action('_set', words.set, command, payload, [
    { key: 'value', name: words.value, type: 'number', min, max, step: step > 0 ? step : null, unit },
  ]);
}

function selectEntity(it: Builder): void {
  const { words, config } = it;
  const command = it.requiredTopic('command_topic');
  const state = it.topic('state_topic');
  const options = sameChoices(optionsIn(it));
  if (state !== null) it.state('', words.value, state, config.value_template, { type: 'enum', options });
  const payload = commandMessage(config.command_template, PLACE_OF_VALUE);
  const choice = options.map(({ value, name }) => ({ value, name }));
  it.action('_set', words.choose, command, payload, [
    { key: 'value', name: words.value, type: 'choice', options: choice },
  ]);
}

function buttonEntity(it: Builder): void {
  const payload = commandMessage(it.config.command_template, it.text('payload_press', 'PRESS'));
  it.action('_press', it.words.press, it.requiredTopic('command_topic'), payload);
}

const ENTITIES: Readonly<Record<string, (it: Builder) => void>> = {
  switch: switchEntity,
  light: lightEntity,
  sensor: sensorEntity,
  binary_sensor: binarySensorEntity,
  cover: coverEntity,
  lock: lockEntity,
  number: numberEntity,
  select: selectEntity,
  button: buttonEntity,
};

/** `key` and `name` (null: the device's own) are those of the entity in its device. */
export function converted(
  { component, config }: AnnouncedEntity,
  key: string,
  name: string | null,
  language: Language,
): Converted {
  const convert = Object.hasOwn(ENTITIES, component) ? ENTITIES[component] : null;
  if (!convert) throw new UnsupportedError('component');
  if (typeof config.encoding === 'string' && !/^utf-?8$/i.test(config.encoding)) throw new UnsupportedError('encoding');
  const builder = new Builder(config, key, name, WORDS[language]);
  convert(builder);
  const { states, actions } = builder.converted;
  if (states.length + actions.length === 0) throw new UnsupportedError('incomplete');
  return builder.converted;
}
