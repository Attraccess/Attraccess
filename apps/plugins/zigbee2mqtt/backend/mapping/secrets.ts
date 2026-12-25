// Network credentials and access codes some devices expose over Zigbee, such as the Wi-Fi settings of a Shelly. They
// never become a state, an event, an argument or a result: what is not described is never read, sent or stored.
import { array, record, text, type Json } from '../z2m/json';

const SECRET =
  /wifi_config|ssid|passw|passcode|psk|credential|secret|network_key|api_key|token|install_code|pin_code|rfid/i;

export function holdsSecret(expose: Json): boolean {
  if ([expose['name'], expose['property']].some((value) => SECRET.test(text(value) ?? ''))) return true;
  return array(expose['features']).some((feature) => {
    const entry = record(feature);
    return entry !== null && holdsSecret(entry);
  });
}
