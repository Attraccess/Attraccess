/** A Sparkplug group, edge node or host id is a segment of an MQTT topic. Mirrors the API's check. */
export const isSparkplugId = (value: string): boolean => /^(?!\s*$)[^+/#\p{Cc}]{1,64}$/u.test(value);
