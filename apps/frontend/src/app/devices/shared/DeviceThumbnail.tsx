import type { DevicePictureDto } from '@attraccess/react-query-client';
import { useState } from 'react';
import { filenameToUrl } from '../../../api';
import { DeviceIcon } from './DeviceIcon';

const SIZES = { xs: 'size-8', sm: 'size-10', md: 'size-14', lg: 'size-24' } as const;

export interface DeviceThumbnailProps {
  /** Without it, or without a picture in it, the neutral icon is shown. */
  picture?: DevicePictureDto;
  size?: keyof typeof SIZES;
}

/**
 * The picture that stands for a device: own upload, product picture, logo, else the neutral icon. One that does not load
 * gives way to the next. Decorative: the name of the device is always next to it.
 */
export function DeviceThumbnail({ picture, size = 'sm' }: Readonly<DeviceThumbnailProps>) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const image = picture?.images.find(({ url }) => !failed.includes(url));
  const tile = `flex shrink-0 items-center justify-center overflow-hidden rounded-3xl border border-separator ${SIZES[size]}`;

  if (!image) {
    return (
      <span aria-hidden="true" className={`${tile} bg-default text-muted`} data-cy="device-thumbnail">
        <DeviceIcon className="size-1/2" />
      </span>
    );
  }
  return (
    // White in light and dark mode: product pictures and logos are made for it.
    <span className={`${tile} bg-white`} data-cy="device-thumbnail">
      <img
        key={image.url}
        alt=""
        src={filenameToUrl(image.url)}
        data-source={image.source}
        className={image.source === 'logo' ? 'size-3/5 object-contain' : 'size-[88%] object-contain'}
        onError={() => setFailed((current) => [...current, image.url])}
      />
    </span>
  );
}
