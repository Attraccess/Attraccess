/** A plugin changed its SCADA metrics. `resourceId` is null for a device of the plugin's own. */
export class ScadaPluginDataChangedEvent {
  static readonly EVENT_NAME = 'scada.plugin-data.changed';

  constructor(
    public readonly pluginName: string,
    public readonly resourceId: number | null,
  ) {}
}
