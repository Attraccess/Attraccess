import {
  UseDevicesGetOneKeyFn,
  useDevicesReadState,
  type ApiError,
  type DeviceDetailsDto,
  type DevicePartDto,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../utils/apiError';
import { useOverviewTranslations } from './useOverviewTranslations';

/** Asks the device for every readable value of a part and puts the answers into the page. */
export function useReadNow(provider: string, deviceId: string, part: DevicePartDto) {
  const { t } = useOverviewTranslations();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const { mutateAsync, isPending } = useDevicesReadState();
  const readable = part.states.filter((state) => state.readable);

  const readNow = async () => {
    try {
      const answers = await Promise.all(
        readable.map((state) =>
          mutateAsync({ path: { provider, deviceId }, body: { part: part.key, state: state.key } }),
        ),
      );
      queryClient.setQueryData<DeviceDetailsDto>(
        UseDevicesGetOneKeyFn({ path: { provider, deviceId } }),
        (device) =>
          device && {
            ...device,
            parts: device.parts.map((each) => ({
              ...each,
              states: each.states.map((state) => {
                const answer = answers.find((found) => found.part === each.key && found.state === state.key);
                return answer ? { ...state, reading: answer.reading } : state;
              }),
            })),
          },
      );
    } catch (error) {
      toast.error({ title: t('values.readNowError'), description: getApiErrorMessage(error as ApiError | Error) });
    }
  };

  return { canRead: readable.length > 0, readNow, isReading: isPending };
}
