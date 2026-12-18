import { PluginLiveUpdatesIdentityProvider } from '@attraccess/plugins-frontend-sdk';
import { PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PluginSlotBoundary } from '../../plugins/PluginSlotBoundary';
import { devicePath, NEW_DEVICE_PATH } from '../shared/devicePaths';
import { DeviceKindSteps } from './DeviceKindSteps';
import { useDeviceKinds } from './useDeviceKinds';
import { useAddTranslations } from './useAddTranslations';

/** The steps of adding one device, which the plugin that offers it renders. Finishing opens the new device. */
export function AddDevicePage() {
  const { t } = useAddTranslations();
  const navigate = useNavigate();
  const { provider = '' } = useParams<{ provider: string }>();
  const entry = useDeviceKinds().find((candidate) => candidate.kind.provider === provider);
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
  const { kind, owner } = entry;
  const body = (
    <PluginSlotBoundary pluginName={owner.pluginName ?? undefined} slotId="device.add" contributionKey={kind.provider}>
      <DeviceKindSteps kind={kind} onAdded={onAdded} onCancel={onCancel} />
    </PluginSlotBoundary>
  );
  return (
    <div data-cy="device-add-page">
      <PageHeader
        title={t('page.title', { title: kind.name })}
        subtitle={kind.description}
        icon={kind.icon}
        backTo={NEW_DEVICE_PATH}
        backLabel={t('page.back')}
      />
      {owner.manifestName ? (
        <PluginLiveUpdatesIdentityProvider name={owner.manifestName}>{body}</PluginLiveUpdatesIdentityProvider>
      ) : (
        body
      )}
    </div>
  );
}
