// MQTT drawer (ATT-499): shows the device's broker settings and connection, and pushes new ones. The device restarts
// to apply them; afterwards the drawer polls until the device reports itself connected.
import {
  Button,
  StandardDrawer,
  StatusAlert,
  TableDataLoadingIndicator,
  type TranslationMessage,
} from '@attraccess/plugins-frontend-ui';
import { DrawerBody, DrawerFooter, DrawerHeader, DrawerHeading } from '@heroui/react';
import { RadioTowerIcon, RefreshCwIcon, SaveIcon, XIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { configureMqtt, getMqttState, type MqttProvisioning, type ShellyDevice, type ShellyMqttState } from '../../api';
import { useShellyTranslations } from '../../i18n';
import { MqttConfigForm } from './MqttConfigForm';
import { MqttSaveStatus } from './MqttSaveStatus';
import { MqttStatusChip } from './MqttStatusChip';
import { initialMqttFormValues, mqttFormError, toMqttConfigInput, type MqttFormValues } from './mqttForm';
import { useMqttConnectionPoll } from './useMqttConnectionPoll';
import { useProvisioningAvailability } from './useProvisioningAvailability';

export function MqttConfigDrawer({
  device,
  onOpenChange,
  onFailed,
}: {
  device: ShellyDevice | null;
  onOpenChange: (open: boolean) => void;
  /** A failed call may have changed the device (e.g. its stored password was rejected): reload the list. */
  onFailed: () => void;
}) {
  const { t, tMessage } = useShellyTranslations();
  const [state, setState] = useState<ShellyMqttState | null>(null);
  const [values, setValues] = useState<MqttFormValues | null>(null);
  const [serverId, setServerId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedOff, setSavedOff] = useState(false);
  const [error, setError] = useState<string | TranslationMessage | null>(null);
  const [revokeFailed, setRevokeFailed] = useState<MqttProvisioning | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const poll = useMqttConnectionPoll(device?.id ?? null, setState);
  const availability = useProvisioningAvailability(serverId);
  const onFailedRef = useRef(onFailed);
  // The device shown now: a save still running for a device the drawer was closed on must not touch this one.
  const deviceIdRef = useRef(device?.id ?? null);
  useEffect(() => {
    onFailedRef.current = onFailed;
    deviceIdRef.current = device?.id ?? null;
  });

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  const { reset: resetPoll } = poll;

  // Save outcomes and errors show above the form, which the admin has usually scrolled past to reach the save button.
  const topRef = useRef<HTMLDivElement>(null);
  const hasNotice = !!error || !!revokeFailed || savedOff || poll.phase !== 'idle';
  useEffect(() => {
    if (hasNotice) topRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [hasNotice, error, revokeFailed, savedOff, poll.phase]);

  useEffect(() => {
    if (!device) return;
    let cancelled = false;
    setState(null);
    setValues(null);
    setError(null);
    setRevokeFailed(null);
    setSavedOff(false);
    resetPoll();
    setLoading(true);
    getMqttState(device.id)
      .then((next) => {
        if (cancelled) return;
        setState(next);
        setValues(initialMqttFormValues(next));
        setServerId(next.provisioned?.mqttServerId ?? null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        onFailedRef.current();
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [device, resetPoll, reloadKey]);

  const save = useCallback(async () => {
    if (!device || !state || !values) return;
    const invalid = mqttFormError(values, state);
    if (invalid) {
      setError(invalid);
      return;
    }
    setSaving(true);
    setError(null);
    setRevokeFailed(null);
    setSavedOff(false);
    resetPoll();
    try {
      const result = await configureMqtt(device.id, toMqttConfigInput(values, state, serverId));
      if (deviceIdRef.current !== device.id) return;
      setState(result);
      setValues({ ...values, password: '' });
      setRevokeFailed(result.revokeFailed);
      if (result.enabled) poll.start();
      else setSavedOff(true);
    } catch (err) {
      onFailedRef.current();
      if (deviceIdRef.current !== device.id) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, [device, poll, resetPoll, serverId, state, values]);

  const zigbee = !!state?.zigbeeMode;
  // Automatic credentials need a selected server that can create broker users.
  const autoBlocked = !!values?.enabled && values.mode === 'provision' && availability.status !== 'available';

  return (
    <StandardDrawer isOpen={!!device} onOpenChange={onOpenChange}>
      <DrawerHeader>
        <div className="sh:flex sh:w-full sh:items-start sh:justify-between sh:gap-3">
          <div className="sh:flex sh:min-w-0 sh:flex-col sh:gap-1">
            <div className="sh:flex sh:flex-wrap sh:items-center sh:gap-2">
              <RadioTowerIcon className="sh:h-5 sh:w-5 sh:shrink-0 sh:text-accent-soft-foreground" />
              <DrawerHeading className="sh:text-lg sh:font-semibold">{t('mqtt.title')}</DrawerHeading>
              {state && !zigbee && <MqttStatusChip state={state} />}
            </div>
            {device && (
              <p className="sh:text-sm sh:text-muted">
                {t('mqtt.description', { name: device.name, address: device.ipAddress })}
              </p>
            )}
          </div>
          <Button isIconOnly variant="ghost" aria-label={t('common.close')} onPress={close}>
            <XIcon size={16} />
          </Button>
        </div>
      </DrawerHeader>
      <DrawerBody>
        <div ref={topRef} className="sh:flex sh:flex-col sh:gap-4">
          <div role="status" aria-live="polite" className="sh:flex sh:flex-col sh:gap-4 sh:empty:hidden">
            {error && (
              <StatusAlert
                status="danger"
                title={state ? t('mqtt.error') : t('mqtt.loadError')}
                data-cy="shelly-mqtt-error"
              >
                {tMessage(error)}
              </StatusAlert>
            )}
            {revokeFailed && (
              <StatusAlert status="warning" title={t('mqtt.revokeFailedTitle')} data-cy="shelly-mqtt-revoke-failed">
                {t('mqtt.revokeFailed', { username: revokeFailed.username })}
              </StatusAlert>
            )}
            <MqttSaveStatus phase={poll.phase} savedOff={savedOff} onRecheck={poll.start} />
          </div>
          {zigbee && (
            <StatusAlert status="accent" title={t('mqtt.zigbee.title')} data-cy="shelly-mqtt-zigbee">
              {t('mqtt.zigbee.message')}
            </StatusAlert>
          )}
          {loading && !state && <TableDataLoadingIndicator />}
          {state && values && (
            <>
              <MqttConfigForm
                state={state}
                values={values}
                onChange={setValues}
                serverId={serverId}
                onServerChange={setServerId}
                availability={availability}
                isDisabled={zigbee || saving}
              />
              {!zigbee && (
                <StatusAlert status="default" title={t('mqtt.restart.title')} data-cy="shelly-mqtt-restart-notice">
                  {t('mqtt.restart.message')}
                </StatusAlert>
              )}
            </>
          )}
        </div>
      </DrawerBody>
      <DrawerFooter>
        <Button variant="secondary" onPress={close}>
          {t('common.close')}
        </Button>
        {!state && !loading && error && (
          <Button variant="secondary" onPress={() => setReloadKey((key) => key + 1)} data-cy="shelly-mqtt-reload">
            <RefreshCwIcon className="sh:h-4 sh:w-4" /> {t('common.refresh')}
          </Button>
        )}
        {!zigbee && (
          <Button
            variant="primary"
            isPending={saving}
            isDisabled={!state || !values || autoBlocked || poll.phase === 'waiting'}
            onPress={() => void save()}
            data-cy="shelly-mqtt-save"
          >
            <SaveIcon className="sh:h-4 sh:w-4" /> {t('mqtt.save')}
          </Button>
        )}
      </DrawerFooter>
    </StandardDrawer>
  );
}
