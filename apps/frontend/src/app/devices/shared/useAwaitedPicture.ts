import { useDevicesGetPicture, type DevicePictureDto } from '@attraccess/react-query-client';

const FIRST_ASK_MS = 2_000;
const LAST_ASK_MS = 15_000;

/** Every time a little later: most pictures are there at once, but a site that does not answer can take minutes. */
const askAgainIn = (asked: number) => Math.min(FIRST_ASK_MS * 1.25 ** asked, LAST_ASK_MS);

/**
 * The picture as it is now: while it is being fetched, it is asked for until it is there. Devices that share a product
 * share the requests; a picture that is awaited has no upload, so the device itself does not matter.
 */
export function useAwaitedPicture(picture: DevicePictureDto | undefined): DevicePictureDto | undefined {
  const isAwaited = picture?.pending === true;
  const { data } = useDevicesGetPicture(
    {
      query: {
        provider: picture?.provider ?? '',
        product: picture?.product ?? undefined,
        logo: picture?.logo ?? undefined,
      },
    },
    undefined,
    {
      enabled: isAwaited,
      refetchInterval: ({ state }) =>
        state.data?.pending === false ? false : askAgainIn(state.dataUpdateCount + state.errorUpdateCount),
    },
  );
  return isAwaited ? (data ?? picture) : picture;
}
