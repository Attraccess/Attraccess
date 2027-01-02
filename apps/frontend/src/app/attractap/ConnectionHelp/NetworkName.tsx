import type { NetworkStatusData } from '../HardwareSetup/SerialConfigurator/Auth';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

export function NetworkName({ network }: Readonly<{ network: NetworkStatusData }>) {
  const { t } = useConnectionHelpTranslations();
  if (network.ethernet_connected) return t('reader.ethernet');
  if (network.wifi_connected) return t('reader.wifi', { ssid: network.wifi_ssid ?? '' });
  return t('reader.noNetwork');
}
