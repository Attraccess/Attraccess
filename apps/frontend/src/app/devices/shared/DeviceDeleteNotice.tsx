import { useDeviceUis } from '../ui/useDeviceUis';

/** What else deleting a device of the provider does, in the provider's own words. Nothing if it says nothing. */
export function DeviceDeleteNotice({ provider }: Readonly<{ provider: string }>) {
  const notice = useDeviceUis().find(({ ui }) => ui.provider === provider)?.ui.deleteNotice;
  return notice ? <p data-cy="device-delete-notice">{notice}</p> : null;
}
