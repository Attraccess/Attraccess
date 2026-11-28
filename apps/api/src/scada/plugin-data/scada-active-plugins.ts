/** The names of the plugins that run on this instance. Only their metrics are part of the feed. */
export interface ScadaActivePlugins {
  names(): Set<string>;
}

export const SCADA_ACTIVE_PLUGINS = Symbol.for('attraccess.scada.active-plugins');
