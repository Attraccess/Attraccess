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

/** The old pages of the plugin and where they lead now. `:nodeId` is carried over. */
export const MATTER_REDIRECTS: readonly { path: string; to: (nodeId: string | undefined) => string }[] = [
  { path: MATTER_BASE_PATH, to: () => MATTER_DEVICES_PATH },
  { path: `${MATTER_BASE_PATH}/devices`, to: () => MATTER_DEVICES_PATH },
  {
    path: `${MATTER_BASE_PATH}/devices/:nodeId`,
    to: (nodeId) => (nodeId ? matterDevicePath(nodeId) : MATTER_DEVICES_PATH),
  },
  { path: `${MATTER_BASE_PATH}/batteries`, to: () => matterSettingsPath('batteries') },
  { path: `${MATTER_BASE_PATH}/infrastructure`, to: () => matterSettingsPath('infrastructure') },
  { path: `${MATTER_BASE_PATH}/thread`, to: () => matterSettingsPath('thread') },
  { path: `${MATTER_BASE_PATH}/commissioning`, to: () => '/devices' },
  { path: `${MATTER_BASE_PATH}/health`, to: () => matterSettingsPath('health') },
  { path: `${MATTER_BASE_PATH}/updates`, to: () => matterSettingsPath('updates') },
];
