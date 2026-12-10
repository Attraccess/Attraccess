import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { useWagoTranslations } from '../i18n';
import type { ResourceController } from './resourceDiagnosticsModel';

const COLORS = { online: 'success', offline: 'danger', unknown: 'default' } as const;

/** Connection state of every controller the resource uses. */
export function ConnectionRows({ controllers }: Readonly<{ controllers: ResourceController[] }>) {
  const { t } = useWagoTranslations();
  const formatDateTime = useDateTimeFormatter();
  return (
    <ul aria-label={t('diagnostics.section.connections')} className="wg:flex wg:flex-col wg:gap-2 wg:text-sm">
      {controllers.map((controller) => (
        <li key={controller.controllerId} className="wg:flex wg:flex-wrap wg:items-center wg:gap-2">
          <span className="wg:min-w-0 wg:break-words">
            {t('diagnostics.section.controller', { name: controller.name })}
          </span>
          <Chip size="sm" variant="soft" color={COLORS[controller.status]}>
            {t(`diagnostics.section.${controller.status}`)}
          </Chip>
          {controller.since && (
            <span className="wg:text-muted">
              {t('diagnostics.section.lastHeard', { time: formatDateTime(controller.since) })}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
