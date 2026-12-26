import { useDevicesGetAll, useDevicesGetOne } from '@attraccess/react-query-client';
import { Button, TableDataLoadingIndicator, PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { isNotFoundError } from '../../../api/isNotFoundError';
import { deviceErrorText } from '../shared/deviceErrorText';
import { devicePath, DEVICES_PATH } from '../shared/devicePaths';
import { MatchRows } from './MatchRows';
import { ReplaceOutcome } from './ReplaceOutcome';
import { isZigbeeTarget, ZIGBEE_PROVIDER } from './replacePaths';
import { ReplaceTargetPicker } from './ReplaceTargetPicker';
import { useMqttDuplicates } from './useMqttDuplicates';
import { useReplacement } from './useReplacement';
import { useReplaceTranslations } from './useReplaceTranslations';

/** Replaces an MQTT device by a Zigbee device in every flow: choose it, match what differs, look, change. */
export function ReplaceMqttDevicePage() {
  const { deviceId = '' } = useParams();
  const { t, language } = useReplaceTranslations();
  const navigate = useNavigate();
  const own = useDevicesGetOne({ path: { provider: 'mqtt', deviceId } }, undefined, { retry: false });
  const all = useDevicesGetAll();
  const duplicates = useMqttDuplicates();
  const [picked, setPicked] = useState<string | null>(null);

  const duplicate = duplicates.entries?.find(({ id }) => id === deviceId);
  const suggested = duplicate?.target.deviceId;
  const targetId = picked ?? suggested ?? null;
  const target = targetId ? { provider: ZIGBEE_PROVIDER, deviceId: targetId } : null;
  const other = useDevicesGetOne({ path: { provider: ZIGBEE_PROVIDER, deviceId: targetId ?? '' } }, undefined, {
    enabled: targetId !== null,
    retry: false,
  });
  const replacement = useReplacement({
    deviceId,
    target,
    from: own.data?.parts,
    to: other.data?.parts,
    language,
  });
  const { matching, preview, apply } = replacement;
  const name = own.data?.name ?? '';
  const back = devicePath({ provider: 'mqtt', id: deviceId });
  const report = preview.data;
  const failure = apply.error ?? preview.error ?? matching.error ?? other.error ?? all.error;

  const chooseTarget = (id: string | null) => {
    if (id === targetId) return;
    replacement.restart();
    setPicked(id);
  };

  const retry = () => void Promise.all([other.refetch(), all.refetch(), replacement.recheck()]);

  // Flows can still name a device that was deleted: its page is there, but nothing about it is known.
  const isGone = isNotFoundError(own.error) || Boolean(own.data?.missing);
  if (!own.data || isGone) {
    return (
      <div>
        <PageHeader title={t('page.fallbackTitle')} backTo={DEVICES_PATH} />
        {own.isLoading ? (
          <TableDataLoadingIndicator />
        ) : (
          <StatusAlert
            status={isGone ? 'warning' : 'danger'}
            role="alert"
            title={t(isGone ? 'page.notFound' : 'page.loadError')}
          >
            {isGone ? undefined : (
              <Button size="sm" variant="secondary" isPending={own.isFetching} onPress={() => void own.refetch()}>
                {t('page.retry')}
              </Button>
            )}
          </StatusAlert>
        )}
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={t('page.title', { name })} backTo={back} />
      <div className="flex flex-col gap-6">
        {!all.error && (
          <ReplaceTargetPicker
            targets={all.data?.devices.filter(isZigbeeTarget)}
            selectedId={targetId}
            suggestedId={suggested}
            onSelect={chooseTarget}
          />
        )}
        {matching.data && matching.data.used.length > 0 && other.data && (
          <MatchRows
            used={matching.data.used}
            parts={other.data.parts}
            chosen={replacement.rows}
            onChoose={replacement.choose}
          />
        )}
        {failure ? (
          <StatusAlert status="danger" role="alert">
            <div className="flex flex-col items-start gap-2">
              {deviceErrorText(failure, t(apply.error ? 'result.applyError' : 'preview.error'), language)}
              {!apply.error && (
                <Button size="sm" variant="secondary" onPress={retry}>
                  {t('page.retry')}
                </Button>
              )}
            </div>
          </StatusAlert>
        ) : null}
        {!report && !failure && targetId !== null && <TableDataLoadingIndicator />}
        {report && targetId !== null && (
          <ReplaceOutcome
            device={{ id: deviceId, name }}
            targetId={targetId}
            duplicateOf={
              duplicate && !duplicate.keptBoth
                ? { provider: duplicate.target.provider, deviceId: duplicate.target.deviceId }
                : undefined
            }
            report={report}
            applied={apply.data}
            hasActions={matching.data?.used.some(({ kind }) => kind === 'actions') ?? false}
            dropsIgnoredLoss={replacement.drops}
            onDropsIgnoredLossChange={replacement.setDrops}
            isApplying={apply.isPending}
            isOutdated={preview.isPlaceholderData}
            isChecking={preview.isFetching}
            onApply={replacement.run}
            onCheckAgain={() => void replacement.recheck()}
            onCancel={() => navigate(back)}
          />
        )}
      </div>
    </div>
  );
}
