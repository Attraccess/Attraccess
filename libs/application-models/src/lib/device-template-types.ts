// What the templates of HTTP devices and of MQTT devices have in common. A template fills the form once and leaves no
// link behind.

export type CustomDeviceTemplateLanguage = 'en' | 'de';
export type CustomDeviceTemplateText = Record<CustomDeviceTemplateLanguage, string>;

export interface CustomDeviceTemplateInput {
  key: string;
  name: CustomDeviceTemplateText;
  description?: CustomDeviceTemplateText;
  /** `server`: the ID of an MQTT server. */
  type: 'server' | 'text' | 'boolean' | 'choice';
  required: boolean;
  default?: string | boolean;
  options?: readonly { value: string; name: CustomDeviceTemplateText }[];
}

export type CustomDeviceTemplateValues = Readonly<Record<string, string | number | boolean | null | undefined>>;

/** What a template reads out of the values the administrator entered. */
export interface CustomDeviceTemplateReader {
  text(key: string): string;
  flag(key: string): boolean;
}

export const trimmedTemplateValue = (value: CustomDeviceTemplateValues[string]): string => String(value ?? '').trim();

/** A topic or address as it is put before `/…`. */
export const withoutTrailingSlash = (text: string): string => {
  let end = text.length;
  while (end > 0 && text[end - 1] === '/') end -= 1;
  return text.slice(0, end);
};

/** The reader of the values of a template; a value that is not entered is the default of its input. */
export function templateReader(
  values: CustomDeviceTemplateValues,
  inputs: readonly CustomDeviceTemplateInput[],
): CustomDeviceTemplateReader {
  const given = (key: string) => values[key] ?? inputs.find((input) => input.key === key)?.default;
  return {
    text: (key) => trimmedTemplateValue(given(key)),
    flag: (key) => given(key) === true || given(key) === 'true',
  };
}

/** The names that more than one template uses. */
export const TEMPLATE_NAMES = {
  on: { en: 'On', de: 'Eingeschaltet' },
  switchOn: { en: 'Switch on', de: 'Einschalten' },
  switchOff: { en: 'Switch off', de: 'Ausschalten' },
  toggle: { en: 'Toggle', de: 'Umschalten' },
  query: { en: 'Ask for the switch state', de: 'Schaltzustand abfragen' },
  power: { en: 'Power', de: 'Leistung' },
  energy: { en: 'Energy', de: 'Energie' },
  voltage: { en: 'Voltage', de: 'Spannung' },
  current: { en: 'Current', de: 'Strom' },
  temperature: { en: 'Temperature', de: 'Temperatur' },
  humidity: { en: 'Humidity', de: 'Luftfeuchtigkeit' },
  battery: { en: 'Battery', de: 'Batterie' },
  occupancy: { en: 'Motion', de: 'Bewegung' },
  contact: { en: 'Closed', de: 'Geschlossen' },
  leak: { en: 'Water leak', de: 'Wasser erkannt' },
} satisfies Record<string, CustomDeviceTemplateText>;
