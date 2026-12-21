// What the RabbitMQ plugin says on the page of an MQTT server it cannot detect a RabbitMQ broker on (ATT-1695): the
// address it probed and why that failed, so a missing panel never needs guessing.
import { Button } from '@attraccess/plugins-frontend-ui';
import { Card, Link } from '@heroui/react';
import { RabbitIcon, RefreshCwIcon } from 'lucide-react';
import { useRabbitmqTranslations } from '../i18n';
import { RabbitmqManagementPortField } from '../settings/RabbitmqManagementPortField';
import type { RabbitmqDetectionResult } from './detection';

export function RabbitmqNotDetectedCard({
  mqttServerId,
  result,
  loading,
  error,
  canManage,
  refresh,
}: {
  mqttServerId: number;
  result: RabbitmqDetectionResult | null;
  loading: boolean;
  /** Why the detection request itself failed. */
  error: string | null;
  canManage: boolean;
  refresh: () => void;
}) {
  const { t, language } = useRabbitmqTranslations();
  const url = result?.managementApi || '';
  const reason = result?.error ?? error ?? t('notDetected.unknown');

  return (
    <div className="rmq:flex rmq:flex-col rmq:gap-3 rmq:w-full" data-cy={`rabbitmq-not-detected-${mqttServerId}`}>
      <Card className="rmq:w-full rmq:border rmq:border-default-200 rmq:dark:border-default-100">
        <Card.Header className="rmq:flex rmq:flex-row rmq:items-center rmq:justify-between rmq:gap-2">
          <div className="rmq:flex rmq:items-center rmq:gap-2">
            <RabbitIcon className="rmq:w-5 rmq:h-5 rmq:text-default-500" />
            <h3 className="rmq:text-base rmq:font-semibold rmq:text-default-700">RabbitMQ</h3>
          </div>
          <Button
            size="sm"
            variant="secondary"
            isPending={loading}
            onPress={refresh}
            data-cy={`rabbitmq-detect-again-${mqttServerId}`}
          >
            <RefreshCwIcon className="rmq:w-4 rmq:h-4" />
            {t('notDetected.again')}
          </Button>
        </Card.Header>
        <Card.Content className="rmq:flex rmq:flex-col rmq:gap-4">
          <p className="rmq:text-sm rmq:text-default-600" data-cy={`rabbitmq-not-detected-reason-${mqttServerId}`}>
            {url ? t('notDetected.reason', { url, error: reason }) : reason}
          </p>
          <p className="rmq:text-sm rmq:text-default-500">
            {t('notDetected.docsPrefix')}{' '}
            <Link
              href={`https://docs.attraccess.com/#/${language === 'de' ? 'de' : 'en'}/plugins/rabbitmq/overview`}
              target="_blank"
              rel="noreferrer"
            >
              {t('notDetected.docs')}
            </Link>
          </p>
        </Card.Content>
      </Card>
      {/* Form fields never sit on a Card surface (ATT-294), so the port field sits below the card. */}
      <div className="rmq:w-full rmq:rounded-2xl rmq:border rmq:border-default-200 rmq:p-4 rmq:dark:border-default-100">
        <RabbitmqManagementPortField mqttServerId={mqttServerId} canManage={canManage} onSaved={refresh} />
      </div>
    </div>
  );
}
