import { AlertStatusIcon, LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import type { PluginDataSummaryDto } from '@attraccess/react-query-client';
import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { useId } from 'react';
import { usePluginsTranslations } from '../usePluginsTranslations';
import { PluginDataList } from './PluginDataList';
import { ProtectedDataConfirmation } from './ProtectedDataConfirmation';

interface Props {
  /** The plugins this removal takes that have data. */
  withData: readonly PluginDataSummaryDto[];
  /** The plugins whose tables the host has no record of: their data cannot be deleted, so the switch is off. */
  unknownStorage: readonly PluginDataSummaryDto[];
  /** Several plugins are removed together (an npm removal with dependants). */
  together: boolean;
  deleteData: boolean;
  onDeleteDataChange: (deleteData: boolean) => void;
  /** The protected data the delete would remove; each needs its plugin name typed. */
  protectedData: readonly PluginDataSummaryDto[];
  confirmations: Readonly<Record<string, string>>;
  onConfirmationChange: (pluginName: string, value: string) => void;
}

/**
 * The data part of the remove-plugin dialog: the switch that also deletes the data (off by default), why it is
 * disabled, what the delete removes, and the typed confirmation of protected data.
 */
export function RemovalDataChoice({
  withData,
  unknownStorage,
  together,
  deleteData,
  onDeleteDataChange,
  protectedData,
  confirmations,
  onConfirmationChange,
}: Props) {
  const { t } = usePluginsTranslations();
  const unavailableId = useId();
  const unavailable = unknownStorage.length > 0;
  if (withData.length === 0 && !unavailable) return null;

  return (
    <>
      <LabeledSwitch
        isSelected={deleteData}
        isDisabled={unavailable}
        onChange={onDeleteDataChange}
        aria-describedby={unavailable ? unavailableId : undefined}
        data-cy="plugins-list-delete-data-switch"
      >
        {t(together ? 'deleteConfirmation.deleteDataTogether' : 'deleteConfirmation.deleteData')}
      </LabeledSwitch>
      {unavailable ? (
        <div
          id={unavailableId}
          className="flex flex-col gap-1 text-sm text-muted"
          data-cy="plugins-list-delete-data-unavailable"
        >
          {unknownStorage.map((data) => (
            <p key={data.pluginId}>
              {t('deleteConfirmation.deleteDataUnavailable', { pluginName: data.pluginName ?? data.pluginId })}
            </p>
          ))}
          {together ? <p>{t('deleteConfirmation.deleteDataUnavailableTogether')}</p> : null}
        </div>
      ) : null}
      {deleteData ? (
        <Alert status="danger" data-cy="plugins-list-delete-data-warning">
          <AlertStatusIcon status="danger" />
          <AlertContent>
            <AlertTitle>{t('deleteConfirmation.deleteDataWarningTitle')}</AlertTitle>
            <AlertDescription>{t('deleteConfirmation.deleteDataWarning')}</AlertDescription>
            <PluginDataList data={withData} />
          </AlertContent>
        </Alert>
      ) : together && withData.length > 0 ? (
        // A removal that takes dependants along says which of them have data, whatever the switch says.
        <div className="flex flex-col gap-1 text-sm">
          <p>{t('deleteConfirmation.dataList')}</p>
          <PluginDataList data={withData} data-cy="plugins-list-delete-data-list" />
        </div>
      ) : null}
      {protectedData.map((data) => (
        <ProtectedDataConfirmation
          key={data.pluginId}
          data={data}
          value={confirmations[data.pluginName ?? ''] ?? ''}
          onChange={(value) => onConfirmationChange(data.pluginName ?? '', value)}
        />
      ))}
    </>
  );
}
