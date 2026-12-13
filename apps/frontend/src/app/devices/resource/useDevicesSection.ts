import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { SectionState } from '../../resources/details/overview/model/types';
import { useOpenableLink } from '../shared/useOpenableLink';
import { useSharedTranslations } from '../shared/useSharedTranslations';
import de from './de.json';
import { describeDevices } from './describeDevices';
import en from './en.json';
import { useResourceDevices } from './useResourceDevices';

/** The Devices tile of a resource. Without devices in its flows there is nothing to show. */
export function useDevicesSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t, language } = useTranslations({ en, de });
  const { t: tShared } = useSharedTranslations();
  const openableLink = useOpenableLink();
  const { devices } = useResourceDevices(resourceId);
  if (devices.length === 0) return { isEmpty: true };
  return describeDevices(devices, { resourceId, t, tShared, language, openableLink });
}
