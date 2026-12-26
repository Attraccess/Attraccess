import {
  useDevicesGetAll,
  useDevicesGetMqttReplacements,
  useDevicesGetOne,
  type DeviceListItemDto,
} from '@attraccess/react-query-client';
import {
  TableDataLoadingIndicator,
  PageHeader,
  SelectableCardList,
  StatusAlert,
} from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { deviceErrorText } from '../shared/deviceErrorText';
import { devicePath } from '../shared/devicePaths';
import { MatchRows } from './MatchRows';
import { ReplacePreview } from './ReplacePreview';
import { ReplaceResult } from './ReplaceResult';
import { ZIGBEE_PROVIDER } from './replacePaths';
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

  const targets: DeviceListItemDto[] = (all.data?.devices ?? []).filter(({ provider }) => provider === ZIGBEE_PROVIDER);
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
  const stillUsed = report ? report.flows.length + report.hidden.converted + report.hidden.conflicts : null;
  const failure = apply.error ?? preview.error ?? matching.error ?? other.error;

  if (own.isLoading || all.isLoading) return <TableDataLoadingIndicator />;
  if (!own.data || !all.data) return <StatusAlert status="danger" role="alert" title={t('page.loadError')} />;

  return (
    <div>
      <PageHeader title={t('page.title', { name })} backTo={back} />
      <div className="flex flex-col gap-6">
        {targets.length === 0 && <p>{t('page.noTargets')}</p>}
        {targets.length > 0 && (
          <SelectableCardList
            aria-label={t('page.with')}
            selectionMode="single"
            selectedId={targetId}
            onSelectionChange={setPicked}
            items={targets}
            getItemId={({ id }) => id}
            getItemTextValue={({ name }) => name}
            maxHeight={320}
            renderItem={(device) => (
              <>
                <span className="font-medium wrap-anywhere">{device.name}</span>
                <span className="text-sm text-muted">
                  {device.id === suggested ? t('page.suggested') : device.providerName}
                </span>
              </>
            )}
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
            {deviceErrorText(failure, t(apply.error ? 'result.applyError' : 'preview.error'), language)}
          </StatusAlert>
        ) : null}
        {report && target && stillUsed !== null && (apply.data || stillUsed === 0) && !preview.isPlaceholderData && (
          <ReplaceResult
            device={{ id: deviceId, name }}
            target={{ provider: target.provider, id: target.deviceId }}
            applied={apply.data}
            stillUsed={stillUsed}
          />
        )}
        {report && stillUsed !== 0 && (
          <ReplacePreview
            report={report}
            dropsIgnoredLoss={replacement.drops}
            onDropsIgnoredLossChange={replacement.setDrops}
            isApplying={apply.isPending}
            isOutdated={preview.isPlaceholderData}
            onApply={replacement.run}
            onCancel={() => navigate(back)}
          />
        )}
      </div>
    </div>
  );
}
