import { DeviceThumbnail, type DeviceThumbnailProps } from './DeviceThumbnail';
import { PolledDeviceThumbnail } from './PolledDeviceThumbnail';

/** A thumbnail where the list around it is not asked for again, such as search results. */
export function AwaitedDeviceThumbnail({
  picture,
  deviceId,
  size,
}: Readonly<DeviceThumbnailProps & { deviceId?: string }>) {
  if (!picture?.pending) return <DeviceThumbnail picture={picture} size={size} />;
  return <PolledDeviceThumbnail picture={picture} deviceId={deviceId} size={size} />;
}
