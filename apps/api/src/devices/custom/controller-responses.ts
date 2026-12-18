// What the controllers of HTTP and MQTT devices answer in common.
export const INVALID = {
  status: 400,
  description: 'The definition cannot be used. `issues` lists every place (`path`) that has to change and why.',
};
export const NOT_FOUND = { status: 404, description: 'There is no such device' };
