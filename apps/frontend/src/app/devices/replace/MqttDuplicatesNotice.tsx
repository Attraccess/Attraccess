import { useDevicesGetMqttReplacements } from '@attraccess/react-query-client';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Link } from 'react-router-dom';
import { DUPLICATES_PATH } from './replacePaths';
import { useReplaceTranslations } from './useReplaceTranslations';

/** Says on the device list that some MQTT devices are probably listed twice. */
export function MqttDuplicatesNotice() {
  const { t } = useReplaceTranslations();
  const { data } = useDevicesGetMqttReplacements(undefined, undefined, { retry: false });
  const count = data?.filter(({ keptBoth }) => !keptBoth).length ?? 0;
  if (count === 0) return null;
  return (
    <div className="mb-4">
      <StatusAlert status="warning" title={t('notice.title', { count })} data-cy="mqtt-duplicates-notice">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{t('notice.message', { count })}</span>
          <Link to={DUPLICATES_PATH} className="text-accent hover:underline">
            {t('notice.review')}
          </Link>
        </div>
      </StatusAlert>
    </div>
  );
}
