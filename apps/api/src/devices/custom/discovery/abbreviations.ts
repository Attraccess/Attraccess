// The short names Home Assistant allows in announcements, as far as Attraccess reads them, and the base topic `~`.
// https://www.home-assistant.io/integrations/mqtt/#supported-abbreviations-in-mqtt-discovery-messages

export type Config = Record<string, unknown>;

const ENTITY: Readonly<Record<string, string>> = {
  avty: 'availability',
  avty_mode: 'availability_mode',
  avty_t: 'availability_topic',
  avty_tpl: 'availability_template',
  bri_cmd_t: 'brightness_command_topic',
  bri_cmd_tpl: 'brightness_command_template',
  bri_scl: 'brightness_scale',
  bri_stat_t: 'brightness_state_topic',
  bri_val_tpl: 'brightness_value_template',
  clr_temp_cmd_t: 'color_temp_command_topic',
  cmd_t: 'command_topic',
  cmd_tpl: 'command_template',
  cmps: 'components',
  cod_form: 'code_format',
  dev: 'device',
  dev_cla: 'device_class',
  e: 'encoding',
  exp_aft: 'expire_after',
  fx_cmd_t: 'effect_command_topic',
  hs_cmd_t: 'hs_command_topic',
  off_dly: 'off_delay',
  on_cmd_type: 'on_command_type',
  o: 'origin',
  ops: 'options',
  p: 'platform',
  pl_avail: 'payload_available',
  pl_cls: 'payload_close',
  pl_lock: 'payload_lock',
  pl_not_avail: 'payload_not_available',
  pl_off: 'payload_off',
  pl_on: 'payload_on',
  pl_open: 'payload_open',
  pl_prs: 'payload_press',
  pl_stop: 'payload_stop',
  pl_unlk: 'payload_unlock',
  pos_clsd: 'position_closed',
  pos_open: 'position_open',
  pos_t: 'position_topic',
  pos_tpl: 'position_template',
  ret: 'retain',
  rgb_cmd_t: 'rgb_command_topic',
  rgbw_cmd_t: 'rgbw_command_topic',
  rgbww_cmd_t: 'rgbww_command_topic',
  set_pos_t: 'set_position_topic',
  set_pos_tpl: 'set_position_template',
  stat_cla: 'state_class',
  stat_closing: 'state_closing',
  stat_clsd: 'state_closed',
  stat_jam: 'state_jammed',
  stat_locked: 'state_locked',
  stat_locking: 'state_locking',
  stat_off: 'state_off',
  stat_on: 'state_on',
  stat_open: 'state_open',
  stat_opening: 'state_opening',
  stat_stopped: 'state_stopped',
  stat_t: 'state_topic',
  stat_tpl: 'state_template',
  stat_unlocked: 'state_unlocked',
  stat_unlocking: 'state_unlocking',
  stat_val_tpl: 'state_value_template',
  sup_clrm: 'supported_color_modes',
  t: 'topic',
  tilt_cmd_t: 'tilt_command_topic',
  uniq_id: 'unique_id',
  unit_of_meas: 'unit_of_measurement',
  val_tpl: 'value_template',
  whit_cmd_t: 'white_command_topic',
  xy_cmd_t: 'xy_command_topic',
};

const DEVICE: Readonly<Record<string, string>> = {
  cns: 'connections',
  ids: 'identifiers',
  mdl: 'model',
  mdl_id: 'model_id',
  mf: 'manufacturer',
  sw: 'sw_version',
};

export const isConfig = (value: unknown): value is Config =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const named = (config: Config, names: Readonly<Record<string, string>>): Config =>
  Object.fromEntries(Object.entries(config).map(([key, value]) => [names[key] ?? key, value]));

/** `~` at the start or the end of a topic stands for the base topic. */
function withBase(config: Config, base: string): Config {
  const full = (value: unknown) =>
    typeof value === 'string' ? value.replace(/^~/, () => base).replace(/~$/, () => base) : value;
  return Object.fromEntries(
    Object.entries(config).map(([key, value]) => [key, key.endsWith('topic') ? full(value) : value]),
  );
}

/** One announced entity with the full names and topics. */
export function expanded(given: Config): Config {
  const { '~': base, ...rest } = given;
  const config = named(rest, ENTITY);
  if (isConfig(config.device)) config.device = named(config.device, DEVICE);
  const online = config.availability;
  if (online !== undefined) {
    config.availability = (Array.isArray(online) ? online : [online]).filter(isConfig).map((it) => named(it, ENTITY));
  }
  if (typeof base !== 'string') return config;
  const complete = withBase(config, base);
  if (Array.isArray(complete.availability)) {
    complete.availability = complete.availability.map((it: Config) => withBase(it, base));
  }
  return complete;
}
