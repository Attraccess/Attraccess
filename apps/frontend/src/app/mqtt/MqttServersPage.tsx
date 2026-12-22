import { PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Plus } from 'lucide-react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import en from './translations/en.json';
import de from './translations/de.json';
import { MqttServerList } from './servers/MqttServerList';

export function MqttServersPage() {
  const { hasPermission } = useAuth();
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();

  if (!hasPermission('resources.update')) {
    return <Navigate to="/" />;
  }

  return (
    <div>
      <PageHeader
        title={t('title')}
        actions={[
          {
            key: 'add-server',
            label: t('addNewServer'),
            icon: <Plus size={16} />,
            variant: 'primary',
            onPress: () => navigate('/devices/mqtt/servers/new'),
            dataCy: 'mqtt-servers-page-add-new-server-button',
          },
        ]}
      />
      <MqttServerList />
    </div>
  );
}
