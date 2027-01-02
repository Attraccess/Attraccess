import { Matches } from 'class-validator';

/** Limits of the text fields; the columns are unbounded `text`, saved values are only checked when sent again. */
export const MQTT_SERVER_LIMITS = {
  name: 255,
  host: 255,
  username: 255,
  password: 1024,
  clientId: 255,
  tlsServername: 255,
  caCert: 65_536,
} as const;

/**
 * No ASCII control characters: a CONNECT sent to a port of another protocol (Valkey, SMTP) could otherwise carry a
 * line break and an inline command of that protocol.
 */
// eslint-disable-next-line no-control-regex -- refusing control characters is the point
const NO_CONTROL_CHARACTERS = /^[^\x00-\x1f\x7f]*$/;
export const noControlCharacters = (field: string) =>
  Matches(NO_CONTROL_CHARACTERS, { message: `${field} must not contain control characters (such as line breaks)` });
/** Something besides spaces. */
export const notBlank = (field: string) => Matches(/\S/, { message: `${field} must not be blank` });
