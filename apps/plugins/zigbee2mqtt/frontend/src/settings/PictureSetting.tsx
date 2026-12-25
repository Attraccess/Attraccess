import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getSettings, saveSettings } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { ErrorAlert } from '../shared/ErrorAlert';

const KEY = ['zigbee2mqtt', 'settings'];

export function PictureSetting() {
  const { t } = useZigbeeTranslations();
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: KEY, queryFn: getSettings });
  const save = useMutation({ mutationFn: saveSettings, onSuccess: (data) => queryClient.setQueryData(KEY, data) });
  return (
    <Card>
      <Card.Header>
        <Card.Title>{t('pictures.title')}</Card.Title>
      </Card.Header>
      <Card.Content className="zz:flex zz:flex-col zz:gap-2">
        <LabeledSwitch
          isSelected={settings.data?.pictures ?? false}
          isDisabled={!settings.data || save.isPending}
          onChange={(on) => save.mutate(on)}
          data-cy="zigbee-pictures"
        >
          {t('pictures.label')}
        </LabeledSwitch>
        <p className="zz:text-sm zz:text-muted">{t('pictures.hint')}</p>
        <ErrorAlert error={settings.error ?? save.error} />
      </Card.Content>
    </Card>
  );
}
