import type { MqttClient } from 'mqtt';

/** The waits after 1, 2, … refused logins in a row; the last one stays. */
export const REFUSAL_WAITS_MS = [5_000, 10_000, 20_000, 40_000, 60_000] as const;

/**
 * The runtime ships without the API's code, so this is its own copy of `apps/api/src/mqtt/refusal-back-off.ts`.
 *
 * Spaces out the attempts of a client with `reconnectOnConnackError` while the broker refuses its login: wrong
 * credentials must neither flood the logs nor trip a broker's lockout. A connection that breaks without a refusal
 * keeps its `reconnectPeriod`; a successful connect, or ending the client (as new credentials do), starts the waits over.
 */
export function backOffWhileRefused(client: MqttClient): void {
  let refusals = 0;
  let usualPeriod: number | undefined;
  // Comes before mqtt.js handles the refusal, which then sets the timer of the next attempt from this option.
  client.on('packetreceive', (packet) => {
    if (packet.cmd !== 'connack' || !(packet.returnCode || packet.reasonCode)) return;
    usualPeriod ??= client.options.reconnectPeriod;
    client.options.reconnectPeriod = REFUSAL_WAITS_MS[Math.min(refusals, REFUSAL_WAITS_MS.length - 1)];
    refusals++;
  });
  // An attempt begins: unless it is refused too, the usual period applies after it.
  client.on('reconnect', () => {
    if (usualPeriod !== undefined) client.options.reconnectPeriod = usualPeriod;
  });
  const startOver = () => (refusals = 0);
  client.on('connect', startOver);
  client.on('end', startOver);
}
