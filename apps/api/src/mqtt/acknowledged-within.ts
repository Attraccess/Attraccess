/** Fails a publish whose acknowledgement takes too long; the publish itself goes on. */
export function acknowledgedWithin(publish: Promise<void>, seconds: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    publish,
    new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const error = new Error(`MQTT publish acknowledgement timed out after ${seconds} seconds`);
        error.name = 'MqttAcknowledgementTimeoutError';
        reject(error);
      }, seconds * 1000);
    }),
  ]).finally(() => clearTimeout(timer));
}
