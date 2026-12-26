export type SupportedLanguage = 'en' | 'de';

/** What one thing of the MQTT device is on the Zigbee device, as the API takes and suggests it. */
export interface KeyMatch {
  part?: string;
  key: string;
  arguments?: Record<string, string>;
  filters?: Record<string, string>;
}
