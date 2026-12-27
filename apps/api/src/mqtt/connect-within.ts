/** A connection within the time limit; rejects with an `MqttConnectionTimeoutError`, so nothing is sent later. */
export function connectWithin<T>(connection: Promise<T>, serverId: number, timeoutSeconds?: number): Promise<T> {
  if (!timeoutSeconds) return connection;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    connection,
    new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        const error = new Error(`Timeout connecting to MQTT server ${serverId}`);
        error.name = 'MqttConnectionTimeoutError';
        reject(error);
      }, timeoutSeconds * 1000);
    }),
  ]).finally(() => clearTimeout(timeout));
}
