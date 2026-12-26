import {
  useDevicesKeepBothDevices,
  type ReplacementDeviceDto,
  type ReplacementReportDto,
} from '@attraccess/react-query-client';
import { Button, ConfirmableButton, DeviceReplacementReport, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { deviceErrorText } from '../shared/deviceErrorText';
import { devicePath } from '../shared/devicePaths';
import { useDeleteDevice } from '../shared/useDeleteDevice';
import { useRefreshDevices } from '../shared/useRefreshDevices';
import { useReplaceTranslations } from './useReplaceTranslations';

interface ReplaceResultProps {
  device: { id: string; name: string };
  target: { provider: string; id: string };
  /** What the MQTT device looks like, while nobody decided about that. */
  duplicateOf?: ReplacementDeviceDto;
  /** The answer of the change; none when nothing was changed here. */
  applied?: ReplacementReportDto;
  /** How many flows still use the MQTT device, hidden ones included. */
  stillUsed: number;
}

/** What was changed, and the MQTT device to delete once no flow uses it. */
export function ReplaceResult({ device, target, duplicateOf, applied, stillUsed }: Readonly<ReplaceResultProps>) {
  const { t, language } = useReplaceTranslations();
  const refresh = useRefreshDevices();
  const result = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { remove, confirmFor } = useDeleteDevice();
  const mqtt = { provider: 'mqtt', ...device };
  const showTarget = () => navigate(devicePath(target), { replace: true });
  const keep = useDevicesKeepBothDevices(undefined, {
    onSuccess: () => {
      void refresh();
      showTarget();
    },
  });
  // The button that was pressed goes with the last flow: go on where the outcome is.
  useEffect(() => {
    if (applied) result.current?.focus();
  }, [applied]);
  // The preview only looks at the flows: a write that failed is known from the try alone.
  const failed = (applied?.flows ?? []).filter(({ conflicts }) => conflicts.some(({ code }) => code === 'failed'));
  const changed = applied
    ? applied.flows.filter(({ status }) => status === 'converted').length + applied.hidden.converted
    : 0;
  const summary = [
    applied ? t('result.changed', { count: changed }) : '',
    stillUsed > 0 ? t('result.stillUsed', { count: stillUsed }) : t(applied ? 'result.unused' : 'result.unusedBefore'),
  ];
  return (
    <div ref={result} tabIndex={-1} role="status" className="flex flex-col gap-3 outline-none">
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
                  showTarget();
                }}
                data-cy="replace-delete"
              />
              {/* Who keeps it has decided: it is not listed as a possible duplicate any more. */}
              <Button
                variant="secondary"
                isPending={keep.isPending}
                onPress={() =>
                  duplicateOf ? keep.mutate({ path: { id: device.id }, body: duplicateOf }) : showTarget()
                }
              >
                {t('result.keep')}
              </Button>
            </>
          )}
        </div>
      </StatusAlert>
      {keep.error ? (
        <StatusAlert status="danger" role="alert">
          {deviceErrorText(keep.error, t('duplicates.keepError'), language)}
        </StatusAlert>
      ) : null}
      {failed.length > 0 && (
        <StatusAlert status="danger" role="alert" title={t('result.failed')}>
          <DeviceReplacementReport flows={failed} hidden={{ converted: 0, conflicts: 0 }} />
        </StatusAlert>
      )}
    </div>
  );
}
