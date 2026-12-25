// Network credentials and access codes some devices expose over Zigbee, such as the Wi-Fi settings of a Shelly or the
// code typed at a keypad. They never become a state, an event, an argument or a result: what is not described is never
// read, sent or stored.
import { array, record, text, type Json } from '../z2m/json';

const either = (...words: string[]) => `(?:${words.join('|')})`;

const KEYS = either('access', 'api', 'encryption', 'link', 'master', 'network', 'private', 'security', 'shared');
const CODES = either('access', 'action', 'admin', 'door', 'entry', 'guest', 'install', 'login', 'master', 'pairing');
const MORE_CODES = either('security', 'unlock', 'user');

/** As whole words, so that a `keypad_lockout`, a `key_1` or an `ir_code_to_send` stays. */
const WORDS = new RegExp(
  `(?:^| )${either(
    'pwd',
    'pass(?! through)',
    'passphrases?',
    'passkeys?',
    'pincodes?',
    // `min_pin_length` and `num_pin_users` say nothing about a code.
    'pins?(?= codes?(?: |$)|$)',
    `(?:wi fi|wifi|wlan|wpa\\d?|psk|${KEYS}) keys?`,
    'wpa\\d?',
    `(?:${CODES}|${MORE_CODES}) codes?`,
  )}(?: |$)`,
);
/** Also within a word, such as `apssid`. */
const PARTS =
  /wifi_config|ssid|passw|passcode|psk|credential|secret|network_key|api_key|token|install_code|pin_code|rfid/i;
const MAX_DEPTH = 8;

/** `lastPinCode`, `last_pin_code` and `Last PIN code` read the same. */
const wordsOf = (value: string): string =>
  value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const isSecret = (value: unknown): boolean => {
  const name = text(value) ?? '';
  return PARTS.test(name) || WORDS.test(wordsOf(name));
};

export function holdsSecret(expose: Json, depth = MAX_DEPTH): boolean {
  // Nobody can say what is further down.
  if (depth === 0) return true;
  if ([expose['name'], expose['property'], expose['label']].some(isSecret)) return true;
  return array(expose['features']).some((feature) => {
    const entry = record(feature);
    return entry !== null && holdsSecret(entry, depth - 1);
  });
}
