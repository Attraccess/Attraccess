import { DeviceReplacementReport, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Link } from 'react-router-dom';
import { useShellyTranslations } from '../i18n';
import { StepHeading } from './StepHeading';
import type { SwitchResult } from './switchRun';

export function SwitchDone({ result }: { result: SwitchResult }) {
  const { t } = useShellyTranslations();
  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3">
      <StatusAlert status="success">
        <StepHeading>{t('zigbee.done')}</StepHeading>
      </StatusAlert>
      {!result.renamed && <StatusAlert status="warning">{t('zigbee.notRenamed')}</StatusAlert>}
      <DeviceReplacementReport flows={result.report.flows} hidden={result.report.hidden} />
      {!result.reachable && <StatusAlert status="danger">{t('zigbee.noWifi')}</StatusAlert>}
      <Link to={`/devices/zigbee2mqtt/${encodeURIComponent(result.deviceId)}`} className="sh:text-accent sh:underline">
        {t('zigbee.open')}
      </Link>
    </div>
  );
}
