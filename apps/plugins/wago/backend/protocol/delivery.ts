/**
 * Whether a failed publish may still have reached the broker: the host gave up waiting for the broker's answer. A
 * message that was not sent fails with another error.
 */
export const mayHaveBeenSent = (error: unknown): boolean =>
  error instanceof Error && error.name === 'MqttAcknowledgementTimeoutError';
