import type { PluginDeviceDetails } from '@attraccess/plugins-frontend-sdk';
import { Button, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import {
  DeviceInterruptionMode,
  useDevicesGetInterruption,
  useDevicesGetInterruptionKey,
  UseDevicesGetInterruptionKeyFn,
  useDevicesSaveInterruption,
} from '@attraccess/react-query-client';
import { Card } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useToastMessage } from '../../../../components/toastProvider';
import { deviceErrorText } from '../../shared/deviceErrorText';
import { refreshInterval } from '../../shared/refreshInterval';
import { useDetailsTranslations } from '../useDetailsTranslations';
import { LastRestore } from './LastRestore';
import { RememberedStates } from './RememberedStates';

const MODES = [DeviceInterruptionMode.RESTORE, DeviceInterruptionMode.OFF, DeviceInterruptionMode.NONE];

interface InterruptionCardProps {
  device: Pick<PluginDeviceDetails, 'provider' | 'id'>;
}

/**
 * "After an interruption": whether Attraccess restores what flows set last. A device without such an action has nothing
 * to choose, so the card is not there.
 */
export function InterruptionCard({ device }: Readonly<InterruptionCardProps>) {
  const { t, language } = useDetailsTranslations();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const headingId = useId();
  const path = { provider: device.provider, deviceId: device.id };
  const { data, error, refetch } = useDevicesGetInterruption({ path }, undefined, { refetchInterval: refreshInterval });
  const { mutateAsync, isPending } = useDevicesSaveInterruption();
  const [picked, setPicked] = useState<DeviceInterruptionMode | null>(null);
  if (data ? !data.isRestorable : !error) return null;
  const mode = picked ?? data?.mode;

  const save = async () => {
    if (!mode) return;
    try {
      const saved = await mutateAsync({ path, body: { mode } });
      // A look that is still under way may have read the earlier choice.
      await queryClient.cancelQueries({ queryKey: [useDevicesGetInterruptionKey] });
      queryClient.setQueryData(UseDevicesGetInterruptionKeyFn({ path }), saved);
      setPicked(null);
      toast.success({ title: t('interruption.saved') });
    } catch (failure) {
      const description = deviceErrorText(failure, t('interruption.forbidden'), language);
      toast.error({ title: t('interruption.saveError'), description });
    }
  };

  return (
    <Card data-cy="device-settings-interruption">
      <Card.Header>
        <Card.Title
          className="text-base"
          render={({ children, ...props }) => (
            <h2 {...props} id={headingId}>
              {children}
            </h2>
          )}
        >
          {t('interruption.title')}
        </Card.Title>
        <Card.Description>{t('interruption.intro')}</Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-col gap-4">
        {data ? (
          <>
            <SelectableCardList
              aria-labelledby={headingId}
              data-cy="device-interruption-mode"
              items={MODES}
              getItemId={(item) => item}
              getItemTextValue={(item) => t(`interruption.modes.${item}.title`)}
              getItemDataCy={(item) => `device-interruption-mode-${item}`}
              renderItem={(item) => (
                <>
                  <span className="font-medium">{t(`interruption.modes.${item}.title`)}</span>
                  <span className="text-sm text-muted">{t(`interruption.modes.${item}.text`)}</span>
                </>
              )}
              isItemDisabled={() => isPending}
              selectionMode="single"
              selectedId={mode ?? null}
              onSelectionChange={(id) => setPicked(MODES.find((item) => item === id) ?? null)}
            />
            <StatusAlert status="warning" title={t('interruption.warningTitle')}>
              {t(`interruption.warnings.${mode ?? data.mode}`)}
            </StatusAlert>
            <Button
              variant="primary"
              className="self-end"
              isDisabled={mode === data.mode}
              isPending={isPending}
              onPress={() => void save()}
              data-cy="device-interruption-save"
            >
              {t('settings.save')}
            </Button>
            <RememberedStates states={data.states} />
            {data.lastRestore && <LastRestore restore={data.lastRestore} />}
          </>
        ) : (
          <StatusAlert status="danger" title={t('interruption.loadError')}>
            <div className="flex flex-col items-start gap-2">
              <span>{deviceErrorText(error, t('interruption.forbidden'), language)}</span>
              <Button size="sm" variant="secondary" onPress={() => void refetch()}>
                {t('retry')}
              </Button>
            </div>
          </StatusAlert>
        )}
      </Card.Content>
    </Card>
  );
}
