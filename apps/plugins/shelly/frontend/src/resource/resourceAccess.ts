/**
 * Whether the signed-in user may see the resource page's Shelly tile (`resources.update`), as an external store the
 * plugin updates on every auth change. Shared by `useResourceDevicesSection` and `ResourceDevices`.
 */
export interface ResourceAccess {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => boolean;
}
