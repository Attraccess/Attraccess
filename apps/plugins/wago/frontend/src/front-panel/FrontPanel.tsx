// Combines controller configuration and live controls on one responsive page.
// FEATURE: WAGO front panel exposes physical terminals and device settings.
import { StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useWagoTranslations } from '../i18n';
import { OnboardCard } from './controls/Cards';
import { FrontPanelDevices } from './controls/FrontPanelDevices';
import { channelEnabledSupport, type Terminal, type PanelConfiguration } from './model';
import { DeviceSettings } from './settings/DeviceSettings';
import { BusSettings } from './settings/BusSettings';
import { TerminalSettings } from './settings/TerminalSettings';
import { AddDeviceButton } from './working-copy/AddDeviceButton';
import { FlowImpactDialog } from './working-copy/FlowImpactDialog';
import { FrontPanelStatusAlerts } from './working-copy/FrontPanelStatusAlerts';
import { ManualOverrideAlert } from './working-copy/ManualOverrideAlert';
import { UnappliedChangesAlert } from './working-copy/UnappliedChangesAlert';
import { useFrontPanel } from './working-copy/useFrontPanel';
import { useControllerModel } from './useControllerModel';

export type Selection =
  | { kind: 'terminal'; terminal: Terminal }
  | { kind: 'bus' }
  | { kind: 'device'; id: string; provisional?: PanelConfiguration };

interface FrontPanelProps {
  controllerId: number;
}

/** The live panel of one controller; the device page around it supplies the title and the navigation. */
export function FrontPanel({ controllerId }: FrontPanelProps) {
  const { t, tExists } = useWagoTranslations();
  const [selection, setSelection] = useState<Selection | null>(null);
  const panel = useFrontPanel(controllerId, selection !== null);
  const model = useControllerModel(controllerId, panel.diagnostics.data);
  /** Only the history has the text of the other reasons, with the names of the rejected version. */
  const rejectionReason = ({ code }: { code: string }) =>
    t(tExists(`panel.rejectionReason.${code}`) ? `panel.rejectionReason.${code}` : 'panel.rejectionInHistory');
  const closeSettings = () => setSelection(null);
  const device =
    selection?.kind === 'device'
      ? (selection.provisional ?? panel.configuration)?.snapshot.modbus?.devices.find(
          (device) => device.id === selection.id,
        )
      : undefined;
  const manualCount = panel.diagnostics.data?.manualOutputChannelIds?.length ?? 0;
  const support = channelEnabledSupport(panel.diagnostics);
  const flowChannelIds = new Set((panel.diagnostics.data?.references ?? []).map((reference) => reference.channelId));

  return (
    <section className="wg:flex wg:w-full wg:min-w-0 wg:flex-col wg:gap-5" aria-label={t('panel.title')}>
      <FrontPanelStatusAlerts panel={panel} />
      <UnappliedChangesAlert panel={panel} />
      {panel.conflict && (
        <StatusAlert status="warning" title={t('panel.conflict')}>
          {t('panel.conflictHint')}
        </StatusAlert>
      )}
      {panel.pending && <StatusAlert status="accent" title={t('panel.applying')} />}
      {panel.diagnostics.data?.configuration.rejected && (
        <StatusAlert status="danger" title={t('panel.rejected')}>
          {[...new Set(panel.diagnostics.data.configuration.rejectionErrors.map(rejectionReason))].join(' ')}
        </StatusAlert>
      )}
      <ManualOverrideAlert manualCount={manualCount} panel={panel} />
      {panel.ready && !panel.live.enabled && (
        <p role="status" className="wg:text-sm wg:text-muted">
          {t('panel.liveUnavailable')}
        </p>
      )}
      {!panel.ready && !panel.loadError && <TableDataLoadingIndicator />}
      {panel.ready && panel.configuration && (
        <>
          <OnboardCard
            configuration={panel.configuration}
            live={panel.live}
            model={model}
            disabled={panel.busy || panel.pending}
            editBus={() => setSelection({ kind: 'bus' })}
            editTerminal={(terminal) => setSelection({ kind: 'terminal', terminal })}
          />
          <FrontPanelDevices
            configuration={panel.configuration}
            panel={panel}
            onEditDevice={(id) => setSelection({ kind: 'device', id })}
          />
          <AddDeviceButton
            panel={panel}
            support={support}
            onAdded={(id, provisional) => setSelection({ kind: 'device', id, provisional })}
          />
          {selection?.kind === 'terminal' && (
            <TerminalSettings
              key={selection.terminal.label}
              configuration={panel.configuration}
              terminal={selection.terminal}
              onChange={panel.edit}
              onClose={closeSettings}
            />
          )}
          {selection?.kind === 'bus' && (
            <BusSettings configuration={panel.configuration} onChange={panel.edit} onClose={closeSettings} />
          )}
          {device && (
            <DeviceSettings
              key={device.id}
              isNew={selection?.kind === 'device' && Boolean(selection.provisional)}
              support={support}
              flowChannelIds={flowChannelIds}
              configuration={
                selection?.kind === 'device' ? (selection.provisional ?? panel.configuration) : panel.configuration
              }
              device={device}
              onChange={panel.edit}
              onClose={closeSettings}
            />
          )}
        </>
      )}
      <FlowImpactDialog panel={panel} model={model} />
    </section>
  );
}
