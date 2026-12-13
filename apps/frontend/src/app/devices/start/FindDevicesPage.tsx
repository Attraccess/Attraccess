import { useCustomDevicesDiscover, type ApiError } from '@attraccess/react-query-client';
import { Button, PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { useState } from 'react';
import { getApiErrorMessage } from '../../../utils/apiError';
import { deviceReasonText } from '../shared/deviceReasonText';
import { DEVICES_PATH } from '../shared/devicePaths';
import { FoundDevices } from './FoundDevices';
import { ServerSelect } from './ServerSelect';
import { useStartTranslations } from './useStartTranslations';

const USUAL_PREFIX = 'homeassistant';
/** The rule of the API. */
const PREFIX = /^[^+#/]+(\/[^+#/]+)*$/;

/** Finds devices that announce themselves on an MQTT server for Home Assistant. */
export function FindDevicesPage() {
  const { t, language } = useStartTranslations();
  const [serverId, setServerId] = useState<string | undefined>();
  const [prefix, setPrefix] = useState(USUAL_PREFIX);
  const { mutate, data, error, isPending, submittedAt } = useCustomDevicesDiscover();
  const searched = prefix.trim() || USUAL_PREFIX;
  const isPrefixValid = PREFIX.test(searched);
  const search = () => mutate({ body: { serverId: Number(serverId), prefix: searched, language } });

  return (
    <div data-cy="device-find">
      <PageHeader title={t('find.title')} subtitle={t('find.subtitle')} backTo={DEVICES_PATH} />
      <div className="flex flex-col gap-6">
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <ServerSelect label={t('find.server')} value={serverId} onChange={setServerId} />
          <TextField value={prefix} onChange={setPrefix} isInvalid={!isPrefixValid} validationBehavior="aria">
            <Label>{t('find.prefix')}</Label>
            <Input spellCheck={false} autoComplete="off" />
            <Description>{t('find.prefixHint')}</Description>
            {!isPrefixValid && <FieldError>{t('find.prefixInvalid')}</FieldError>}
          </TextField>
        </div>
        <Button
          variant="primary"
          className="self-start"
          isDisabled={serverId === undefined || !isPrefixValid}
          isPending={isPending}
          onPress={search}
          data-cy="device-find-search"
        >
          {t('find.search')}
        </Button>
        {isPending && <p aria-live="polite">{t('find.searching')}</p>}
        {error && (
          <StatusAlert status="danger" title={t('find.failed')}>
            {getApiErrorMessage(error as ApiError | Error)}
          </StatusAlert>
        )}
        {data?.reason && (
          <StatusAlert
            status="warning"
            title={t('find.impossible', { reason: deviceReasonText(data.reason, language) })}
          />
        )}
        {data && !data.reason && <FoundDevices key={submittedAt} devices={data.devices} />}
      </div>
    </div>
  );
}
