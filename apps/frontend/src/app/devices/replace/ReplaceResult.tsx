import type { ReplacementReportDto } from '@attraccess/react-query-client';
import { Button, ConfirmableButton, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import { devicePath } from '../shared/devicePaths';
import { useDeleteDevice } from '../shared/useDeleteDevice';
import { useReplaceTranslations } from './useReplaceTranslations';

interface ReplaceResultProps {
  device: { id: string; name: string };
  target: { provider: string; id: string };
  /** The answer of the change; none when nothing was changed here. */
  applied?: ReplacementReportDto;
  /** How many flows still use the MQTT device, hidden ones included. */
  stillUsed: number;
}

/** What was changed, and the MQTT device to delete once no flow uses it. */
export function ReplaceResult({ device, target, applied, stillUsed }: Readonly<ReplaceResultProps>) {
  const { t } = useReplaceTranslations();
  const navigate = useNavigate();
  const { remove, confirmFor } = useDeleteDevice();
  const mqtt = { provider: 'mqtt', ...device };
  const changed = applied
    ? applied.flows.filter(({ status }) => status === 'converted').length + applied.hidden.converted
    : 0;
  const summary = [
    applied ? t('result.changed', { count: changed }) : '',
    stillUsed > 0 ? t('result.stillUsed', { count: stillUsed }) : t(applied ? 'result.unused' : 'result.unusedBefore'),
  ];
  return (
    <StatusAlert
      status={stillUsed > 0 ? 'warning' : 'success'}
      title={summary.join(' ').trim()}
      data-cy="replace-result"
    >
      <div className="flex flex-wrap items-center gap-2">
        {stillUsed > 0 ? (
          <>
            <Button variant="secondary" isDisabled>
              {t('result.delete')}
            </Button>
            <span className="text-sm text-muted">{t('result.notYet')}</span>
          </>
        ) : (
          <>
            <ConfirmableButton
              label={t('result.delete')}
              status="error"
              confirm={confirmFor(mqtt)}
              onConfirm={async () => {
                await remove(mqtt);
                navigate(devicePath(target));
              }}
              data-cy="replace-delete"
            />
            <Button variant="secondary" onPress={() => navigate(devicePath(target))}>
              {t('result.keep')}
            </Button>
          </>
        )}
      </div>
    </StatusAlert>
  );
}
