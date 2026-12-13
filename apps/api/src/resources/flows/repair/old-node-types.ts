// Node types of version 1 that devices replaced, with the node that does the same today. Literals on purpose: the
// product no longer knows them.
const CONTROL = 'output.device.control';
const EVENT = 'input.device.event';

const REPLACEMENTS: Readonly<Record<string, string>> = {
  'input.mqtt.message.received': EVENT,
  'processing.mqtt.waitForMessage': 'processing.device.wait',
  'output.mqtt.sendMessage': CONTROL,
  'output.http.sendRequest': CONTROL,
  'output.companion.lock-pc': CONTROL,
  'output.companion.unlock-pc': CONTROL,
  'input.companion.idle': EVENT,
  'input.companion.active': EVENT,
  'input.companion.foreground_app_changed': EVENT,
  'input.companion.usb_device_connected': EVENT,
  'input.companion.usb_device_disconnected': EVENT,
};

/** The node type that replaced this one; null for a type that was not replaced. */
export const replacementOf = (type: string): string | null =>
  Object.hasOwn(REPLACEMENTS, type) ? REPLACEMENTS[type] : null;
