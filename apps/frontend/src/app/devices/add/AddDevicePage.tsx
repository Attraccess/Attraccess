import { PluginLiveUpdatesIdentityProvider } from '@attraccess/plugins-frontend-sdk';
import { PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PluginSlotBoundary } from '../../plugins/PluginSlotBoundary';
import { devicePath, NEW_DEVICE_PATH } from '../shared/devicePaths';
import { useAddOptions } from './useAddOptions';
import { useAddTranslations } from './useAddTranslations';

/** The steps of adding one device, which the plugin that offers it renders. Finishing opens the new device. */
export function AddDevicePage() {
  const { t } = useAddTranslations();
  const navigate = useNavigate();
  const { provider = '', option: optionKey = '' } = useParams<{ provider: string; option: string }>();
  const entry = useAddOptions().find(
    (candidate) => candidate.provider === provider && candidate.option.key === optionKey,
  );
  const onAdded = useCallback(
    (deviceId: string) => navigate(devicePath({ provider, id: deviceId }), { replace: true }),
    [navigate, provider],
  );
  const onCancel = useCallback(() => navigate(NEW_DEVICE_PATH), [navigate]);

  if (!entry) {
    return (
      <div>
        <PageHeader title={t('page.back')} backTo={NEW_DEVICE_PATH} />
        <StatusAlert status="warning" title={t('page.notFound')}>
          {t('page.notFoundText')}
        </StatusAlert>
      </div>
    );
  }
  const { option, owner } = entry;
  const body = (
    <PluginSlotBoundary pluginName={owner.pluginName ?? undefined} slotId="device.add" contributionKey={option.key}>
      {option.render({ onAdded, onCancel })}
    </PluginSlotBoundary>
  );
  return (
    <div data-cy="device-add-page">
      <PageHeader
        title={t('page.title', { title: option.title })}
        subtitle={option.description}
        icon={option.icon}
        backTo={NEW_DEVICE_PATH}
      />
      {owner.manifestName ? (
        <PluginLiveUpdatesIdentityProvider name={owner.manifestName}>{body}</PluginLiveUpdatesIdentityProvider>
      ) : (
        body
      )}
    </div>
  );
}
