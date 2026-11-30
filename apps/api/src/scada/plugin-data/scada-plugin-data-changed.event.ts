/** A plugin changed its SCADA metrics. `resourceId` is null for a device of the plugin's own. */
export class ScadaPluginDataChangedEvent {
  static readonly EVENT_NAME = 'scada.plugin-data.changed';

  constructor(
    public readonly pluginName: string,
    public readonly resourceId: number | null,
    /** Whether the plugin has personal metrics may have changed, and with it its default in every feed. */
    public readonly everywhere = false,
  ) {}
}
