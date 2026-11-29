import { SPARKPLUG_ID_PATTERN } from '@attraccess/application-models';

/** A Sparkplug group, edge node or host id is a segment of an MQTT topic. The API checks the same pattern. */
export const isSparkplugId = (value: string): boolean => SPARKPLUG_ID_PATTERN.test(value);
