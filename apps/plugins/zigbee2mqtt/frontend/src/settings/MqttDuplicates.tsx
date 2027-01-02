// MQTT devices that are probably devices of this plugin: core lists them and replaces them.
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { listMqttReplacements } from '../api';
import { useZigbeeTranslations } from '../i18n';

export function MqttDuplicates() {
  const { t } = useZigbeeTranslations();
  // Without the permission for it there is nothing to say.
  const list = useQuery({ queryKey: ['zigbee2mqtt', 'duplicates'], queryFn: listMqttReplacements, retry: false });
  const count = list.data?.filter(({ keptBoth, target }) => !keptBoth && target.provider === 'zigbee2mqtt').length ?? 0;
  if (count === 0) return null;
  return (
    <StatusAlert status="warning" title={t('duplicates.title', { count })} data-cy="zigbee-duplicates">
      <div className="zz:flex zz:flex-wrap zz:items-center zz:justify-between zz:gap-2">
        <span>{t('duplicates.message', { count })}</span>
        <Link to="/devices/duplicates" className="zz:text-accent zz:hover:underline">
          {t('duplicates.review')}
        </Link>
      </div>
    </StatusAlert>
  );
}
