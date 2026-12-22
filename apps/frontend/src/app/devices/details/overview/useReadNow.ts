import {
  UseDevicesGetOneKeyFn,
  useDevicesReadState,
  type DeviceDetailsDto,
  type DevicePartDto,
  type DeviceStateReadDto,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useToastMessage } from '../../../../components/toastProvider';
import { deviceErrorText } from '../../shared/deviceErrorText';
import { useOverviewTranslations } from './useOverviewTranslations';

/** The answer to one read, put into the loaded device. */
const withAnswer = (device: DeviceDetailsDto, answer: DeviceStateReadDto): DeviceDetailsDto => ({
  ...device,
  parts: device.parts.map((part) =>
    part.key === answer.part
      ? {
          ...part,
          states: part.states.map((state) =>
            state.key === answer.state ? { ...state, reading: answer.reading } : state,
          ),
        }
      : part,
  ),
});

/**
 * Asks the device for every readable value of a part and puts each answer into the page as it comes. One value after
 * the other: a small device (a Shelly) does not cope with many requests at once.
 */
export function useReadNow(provider: string, deviceId: string, part: DevicePartDto) {
  const { t, language } = useOverviewTranslations();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const { mutateAsync } = useDevicesReadState();
  const [isReading, setIsReading] = useState(false);
  const readable = part.states.filter((state) => state.readable);

  const readNow = async () => {
    setIsReading(true);
    try {
      for (const state of readable) {
        const answer = await mutateAsync({ path: { provider, deviceId }, body: { part: part.key, state: state.key } });
        queryClient.setQueryData<DeviceDetailsDto>(
          UseDevicesGetOneKeyFn({ path: { provider, deviceId } }),
          (device) => device && withAnswer(device, answer),
        );
      }
    } catch (error) {
      toast.error({ title: t('values.readNowError'), description: deviceErrorText(error, t('forbidden'), language) });
    } finally {
      setIsReading(false);
    }
  };

  return { canRead: readable.length > 0, readNow, isReading };
}
