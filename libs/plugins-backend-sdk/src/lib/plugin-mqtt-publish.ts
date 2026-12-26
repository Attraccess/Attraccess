/**
 * Whether a failed `context.mqtt.publish` may still have reached the broker: it did not answer in time, or the
 * connection ended before it did. Then nobody knows whether the message arrives, so never undo what it announced, such
 * as a credential the device may use by now. With any other error the message was not sent.
 */
export function mayHaveBeenSent(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'MqttAcknowledgementTimeoutError' || error.message === 'Connection closed')
  );
}
