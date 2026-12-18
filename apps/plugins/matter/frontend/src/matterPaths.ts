// The URLs of the host pages the plugin links to. A leaf module (no components), so everything can use it.

/** The plugin's old pages, which now redirect (see `MATTER_REDIRECTS`). */
export const MATTER_BASE_PATH = '/matter';

/** The tabs of the plugin's section under Settings. */
export type MatterSettingsTabKey = 'network' | 'thread' | 'infrastructure' | 'batteries' | 'health' | 'updates';

/** The URL param of the host's Settings page that selects the tab of the plugin's section. */
export const MATTER_SETTINGS_TAB_PARAM = 'matterTab';

/** The plugin's section on the host's Settings page, on one of its tabs. */
export const matterSettingsPath = (tab: MatterSettingsTabKey): string =>
  `/settings?${MATTER_SETTINGS_TAB_PARAM}=${tab}`;

/** The device list of the host, narrowed to the Matter devices. */
export const MATTER_DEVICES_PATH = '/devices?provider=matter';

/** A device's page of the host. */
export const matterDevicePath = (nodeId: string): string => `/devices/matter/${encodeURIComponent(nodeId)}`;

/**
 * The tabs the plugin adds to a device page; the old per-device pages lead to them. The node facts tab is `node`, not
 * `details`: the host redirects `/devices/:provider/:deviceId/details` to the Overview, so a `details` tab never opens.
 */
const MATTER_DEVICE_TABS: Readonly<Record<string, string>> = {
  endpoints: 'endpoints',
  details: 'node',
  health: 'node',
  history: 'history',
};

/** The old pages of the plugin and where they lead now. `:nodeId` and `:tab` are carried over. */
export const MATTER_REDIRECTS: readonly {
  path: string;
  to: (nodeId: string | undefined, tab?: string) => string;
}[] = [
  { path: MATTER_BASE_PATH, to: () => MATTER_DEVICES_PATH },
  { path: `${MATTER_BASE_PATH}/devices`, to: () => MATTER_DEVICES_PATH },
  {
    path: `${MATTER_BASE_PATH}/devices/:nodeId`,
    to: (nodeId) => (nodeId ? matterDevicePath(nodeId) : MATTER_DEVICES_PATH),
  },
  {
    path: `${MATTER_BASE_PATH}/devices/:nodeId/:tab`,
    to: (nodeId, tab) => {
      if (!nodeId) return MATTER_DEVICES_PATH;
      const key = tab ? MATTER_DEVICE_TABS[tab] : undefined;
      return key ? `${matterDevicePath(nodeId)}/${key}` : matterDevicePath(nodeId);
    },
  },
  { path: `${MATTER_BASE_PATH}/batteries`, to: () => matterSettingsPath('batteries') },
  { path: `${MATTER_BASE_PATH}/infrastructure`, to: () => matterSettingsPath('infrastructure') },
  { path: `${MATTER_BASE_PATH}/thread`, to: () => matterSettingsPath('thread') },
  { path: `${MATTER_BASE_PATH}/commissioning`, to: () => '/devices/new/matter' },
  { path: `${MATTER_BASE_PATH}/health`, to: () => matterSettingsPath('health') },
  { path: `${MATTER_BASE_PATH}/updates`, to: () => matterSettingsPath('updates') },
];
