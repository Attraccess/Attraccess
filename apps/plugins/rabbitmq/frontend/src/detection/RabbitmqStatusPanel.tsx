// Connection-status panel for the MQTT server detail slot (ATT-521).
//
// Appears only for MQTT servers detected as RabbitMQ brokers. Shows whether the
// management API is reachable, whether the configured credentials are accepted,
// and the broker / management-plugin versions. No management actions yet —
// status only.
import { Button } from '@attraccess/plugins-frontend-ui';
import { Alert, AlertContent, AlertDescription, Card, Chip } from '@heroui/react';
import { CheckCircle2Icon, RabbitIcon, RefreshCwIcon, XCircleIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useDetection } from './detection';
import { useRabbitmqTranslations } from '../i18n';
import { RabbitmqManagementPortField } from '../settings/RabbitmqManagementPortField';
import { MISSING_VALUE } from '../useRabbitmqFormatters';

function StatusRow({ ok, label, value }: { ok: boolean; label: string; value: ReactNode }) {
  return (
    <div className="rmq:flex rmq:items-center rmq:justify-between rmq:gap-3 rmq:py-1.5">
      <div className="rmq:flex rmq:items-center rmq:gap-2">
        {ok ? (
          <CheckCircle2Icon className="rmq:w-4 rmq:h-4 rmq:text-success" />
        ) : (
          <XCircleIcon className="rmq:w-4 rmq:h-4 rmq:text-danger" />
        )}
        <span className="rmq:text-sm rmq:text-default-600">{label}</span>
      </div>
      <span className="rmq:text-sm rmq:font-medium rmq:text-default-700">{value}</span>
    </div>
  );
}

export function RabbitmqStatusPanel({
  mqttServerId,
  canManage = false,
}: {
  mqttServerId: number;
  canManage?: boolean;
}) {
  const { t } = useRabbitmqTranslations();
  const { result, loading, refresh } = useDetection(mqttServerId);

  // Render nothing for non-RabbitMQ servers (and while the first probe is still
  // running / if detection failed), so the detail view is unchanged unless a
  // RabbitMQ broker is positively detected.
  if (!result?.isRabbitMQ) {
    return null;
  }

  return (
    <div className="rmq:flex rmq:flex-col rmq:gap-3 rmq:w-full" data-cy={`rabbitmq-status-panel-${mqttServerId}`}>
      <Card className="rmq:w-full rmq:border rmq:border-default-200 rmq:dark:border-default-100">
        <Card.Header className="rmq:flex rmq:flex-row rmq:items-center rmq:justify-between rmq:gap-2">
          <div className="rmq:flex rmq:items-center rmq:gap-2">
            <RabbitIcon className="rmq:w-5 rmq:h-5 rmq:text-accent-soft-foreground" />
            <h3 className="rmq:text-base rmq:font-semibold rmq:text-default-700">RabbitMQ</h3>
            <Chip color="accent" variant="soft" size="sm">
              {t('status.detected')}
            </Chip>
          </div>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label={t('status.refresh')}
            data-cy={`rabbitmq-status-refresh-${mqttServerId}`}
            onPress={refresh}
            isPending={loading}
          >
            <RefreshCwIcon className="rmq:w-4 rmq:h-4" />
          </Button>
        </Card.Header>
        <Card.Content className="rmq:flex rmq:flex-col rmq:gap-1">
          <StatusRow
            ok={result.reachable}
            label={t('status.reachable')}
            value={t(result.reachable ? 'common.yes' : 'common.no')}
          />
          <StatusRow
            ok={result.authOk}
            label={t('status.auth')}
            value={t(result.authOk ? 'status.ok' : 'status.failed')}
          />
          <div className="rmq:flex rmq:items-center rmq:justify-between rmq:gap-3 rmq:py-1.5">
            <span className="rmq:text-sm rmq:text-default-600">{t('status.managementVersion')}</span>
            <span className="rmq:text-sm rmq:font-medium rmq:text-default-700">
              {result.managementVersion ?? MISSING_VALUE}
            </span>
          </div>
          <div className="rmq:flex rmq:items-center rmq:justify-between rmq:gap-3 rmq:py-1.5">
            <span className="rmq:text-sm rmq:text-default-600">{t('status.version')}</span>
            <span className="rmq:text-sm rmq:font-medium rmq:text-default-700">
              {result.rabbitmqVersion ?? MISSING_VALUE}
            </span>
          </div>
          <div className="rmq:flex rmq:items-center rmq:justify-between rmq:gap-3 rmq:py-1.5">
            <span className="rmq:text-sm rmq:text-default-600">{t('status.api')}</span>
            <code className="rmq:min-w-0 rmq:break-words rmq:text-right rmq:text-xs rmq:text-default-500">
              {result.managementApi || MISSING_VALUE}
            </code>
          </div>

          {result.error && (
            <Alert status={result.reachable ? 'warning' : 'danger'} className="rmq:mt-2">
              <AlertContent>
                <AlertDescription>{result.error}</AlertDescription>
              </AlertContent>
            </Alert>
          )}
        </Card.Content>
      </Card>
      {/* Form fields never sit on a Card surface (ATT-294), so the port field sits below the card. */}
      <div className="rmq:w-full rmq:rounded-2xl rmq:border rmq:border-default-200 rmq:p-4 rmq:dark:border-default-100">
        <RabbitmqManagementPortField mqttServerId={mqttServerId} canManage={canManage} onSaved={refresh} />
      </div>
    </div>
  );
}
