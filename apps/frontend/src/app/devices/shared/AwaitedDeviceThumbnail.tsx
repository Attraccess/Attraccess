import { DeviceThumbnail, type DeviceThumbnailProps } from './DeviceThumbnail';
import { useAwaitedPicture } from './useAwaitedPicture';

/** A thumbnail where what it belongs to is not asked for again by itself, such as a search result. */
export function AwaitedDeviceThumbnail({ picture, size }: Readonly<DeviceThumbnailProps>) {
  return <DeviceThumbnail picture={useAwaitedPicture(picture)} size={size} />;
}
