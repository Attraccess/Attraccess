import { useDevicesGetPicture, type DevicePictureDto } from '@attraccess/react-query-client';
import { DeviceThumbnail, type DeviceThumbnailProps } from './DeviceThumbnail';

const ASK_EVERY_MS = 2_000;
/** A picture that is not there after a minute comes with the next search. */
const MAX_ASKS = 30;

/** A thumbnail whose picture is being fetched: asks for it now and then. */
export function PolledDeviceThumbnail({
  picture,
  deviceId,
  size,
}: Readonly<DeviceThumbnailProps & { picture: DevicePictureDto; deviceId?: string }>) {
  const { data } = useDevicesGetPicture(
    {
      query: {
        provider: picture.provider,
        deviceId,
        product: picture.product ?? undefined,
        logo: picture.logo ?? undefined,
      },
    },
    undefined,
    {
      refetchInterval: ({ state }) =>
        state.data?.pending === false || state.dataUpdateCount >= MAX_ASKS ? false : ASK_EVERY_MS,
    },
  );
  return <DeviceThumbnail picture={data ?? picture} size={size} />;
}
