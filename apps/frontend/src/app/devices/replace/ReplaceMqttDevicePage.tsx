import {
  useDevicesGetAll,
  useDevicesGetMqttReplacements,
  useDevicesGetOne,
  type DeviceListItemDto,
} from '@attraccess/react-query-client';
import { TableDataLoadingIndicator, PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { deviceErrorText } from '../shared/deviceErrorText';
import { devicePath } from '../shared/devicePaths';
import { MatchRows } from './MatchRows';
import { ReplaceOutcome } from './ReplaceOutcome';
import { isZigbeeTarget, ZIGBEE_PROVIDER } from './replacePaths';
import { ReplaceTargetPicker } from './ReplaceTargetPicker';
import { useReplacement } from './useReplacement';
import { useReplaceTranslations } from './useReplaceTranslations';

/** Replaces an MQTT device by a Zigbee device in every flow: choose it, match what differs, look, change. */
export function ReplaceMqttDevicePage() {
  const { deviceId = '' } = useParams();
  const { t, language } = useReplaceTranslations();
  const navigate = useNavigate();
  const own = useDevicesGetOne({ path: { provider: 'mqtt', deviceId } }, undefined, { retry: false });
  const all = useDevicesGetAll();
  const duplicates = useDevicesGetMqttReplacements();
  const [picked, setPicked] = useState<string | null>(null);

  const targets: DeviceListItemDto[] = (all.data?.devices ?? []).filter(isZigbeeTarget);
  const suggested = duplicates.data?.find(({ id }) => id === deviceId)?.target.deviceId;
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
  const failure = apply.error ?? preview.error ?? matching.error ?? other.error;

  const chooseTarget = (id: string | null) => {
    if (id === targetId) return;
    replacement.restart();
    setPicked(id);
  };

  if (own.isLoading || all.isLoading) return <TableDataLoadingIndicator />;
  if (!own.data || !all.data) return <StatusAlert status="danger" role="alert" title={t('page.loadError')} />;

  return (
    <div>
      <PageHeader title={t('page.title', { name })} backTo={back} />
      <div className="flex flex-col gap-6">
        <ReplaceTargetPicker targets={targets} selectedId={targetId} suggestedId={suggested} onSelect={chooseTarget} />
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
            {deviceErrorText(failure, t(apply.error ? 'result.applyError' : 'preview.error'), language)}
          </StatusAlert>
        ) : null}
        {report && targetId !== null && (
          <ReplaceOutcome
            device={{ id: deviceId, name }}
            targetId={targetId}
            report={report}
            applied={apply.data}
            dropsIgnoredLoss={replacement.drops}
            onDropsIgnoredLossChange={replacement.setDrops}
            isApplying={apply.isPending}
            isOutdated={preview.isPlaceholderData}
            onApply={replacement.run}
            onCheckAgain={() => void replacement.recheck()}
            onCancel={() => navigate(back)}
          />
        )}
      </div>
    </div>
  );
}
