// MQTT settings of one device (ATT-499): shows its broker settings and connection, and pushes new ones. The device
// restarts to apply them; afterwards the panel polls until the device reports itself connected.
import {
  Button,
  StatusAlert,
  TableDataLoadingIndicator,
  type TranslationMessage,
} from '@attraccess/plugins-frontend-ui';
import { RefreshCwIcon, SaveIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { configureMqtt, getMqttState, type MqttProvisioning, type ShellyDevice, type ShellyMqttState } from '../../api';
import { useShellyTranslations } from '../../i18n';
import { MqttConfigForm } from './MqttConfigForm';
import { MqttDrawerNotices } from './MqttDrawerNotices';
import { MqttStatusChip } from './MqttStatusChip';
import { initialMqttFormValues, mqttFormError, toMqttConfigInput, type MqttFormValues } from './mqttForm';
import { useMqttConnectionPoll } from './useMqttConnectionPoll';
import { useProvisioningAvailability } from './useProvisioningAvailability';

export function MqttConfigPanel({
  device,
  onFailed,
}: {
  device: ShellyDevice;
  /** A failed call may have changed the device (e.g. its stored password was rejected): reload the list. */
  onFailed: () => void;
}) {
  const { t } = useShellyTranslations();
  const [state, setState] = useState<ShellyMqttState | null>(null);
  const [values, setValues] = useState<MqttFormValues | null>(null);
  const [serverId, setServerId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedOff, setSavedOff] = useState(false);
  const [error, setError] = useState<string | TranslationMessage | null>(null);
  const [revokeFailed, setRevokeFailed] = useState<MqttProvisioning | null>(null);
  const [restartUnconfirmed, setRestartUnconfirmed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const poll = useMqttConnectionPoll(device.id, setState);
  const availability = useProvisioningAvailability(serverId);
  const onFailedRef = useRef(onFailed);
  // The device shown now: a save still running for another device must not touch this one.
  const deviceIdRef = useRef(device.id);
  useEffect(() => {
    onFailedRef.current = onFailed;
    deviceIdRef.current = device.id;
  });

  const { reset: resetPoll } = poll;

  // Save outcomes and errors show above the form, which the admin has usually scrolled past to reach the save button.
  const topRef = useRef<HTMLDivElement>(null);
  const hasNotice = !!error || !!revokeFailed || savedOff || poll.phase !== 'idle';
  useEffect(() => {
    if (hasNotice) topRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [hasNotice, error, revokeFailed, savedOff, poll.phase]);

  const deviceId = device.id;
  useEffect(() => {
    let cancelled = false;
    setState(null);
    setValues(null);
    setError(null);
    setRevokeFailed(null);
    setRestartUnconfirmed(false);
    setSavedOff(false);
    resetPoll();
    setLoading(true);
    getMqttState(deviceId)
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
  }, [deviceId, resetPoll, reloadKey]);

  const save = useCallback(async () => {
    if (!state || !values) return;
    const invalid = mqttFormError(values, state);
    if (invalid) {
      setError(invalid);
      return;
    }
    setSaving(true);
    setError(null);
    setRevokeFailed(null);
    setRestartUnconfirmed(false);
    setSavedOff(false);
    resetPoll();
    try {
      const result = await configureMqtt(device.id, toMqttConfigInput(values, state, serverId));
      if (deviceIdRef.current !== device.id) return;
      setState(result);
      setValues({ ...values, password: '' });
      setRevokeFailed(result.revokeFailed);
      setRestartUnconfirmed(result.restartUnconfirmed);
      if (result.enabled) poll.start();
      else setSavedOff(true);
    } catch (err) {
      onFailedRef.current();
      if (deviceIdRef.current !== device.id) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, [device.id, poll, resetPoll, serverId, state, values]);

  const zigbee = !!state?.zigbeeMode;
  // Automatic credentials need a selected server that can create broker users.
  const autoBlocked = !!values?.enabled && values.mode === 'provision' && availability.status !== 'available';

  return (
    <div className="sh:flex sh:flex-col sh:gap-4">
      {state && !zigbee && (
        <div>
          <MqttStatusChip state={state} />
        </div>
      )}
      <div ref={topRef} className="sh:flex sh:flex-col sh:gap-4">
        <MqttDrawerNotices
          error={error}
          loaded={!!state}
          revokeFailed={revokeFailed}
          restartUnconfirmed={restartUnconfirmed}
          phase={poll.phase}
          savedOff={savedOff}
          onRecheck={poll.start}
        />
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
      <div className="sh:flex sh:flex-wrap sh:justify-end sh:gap-2">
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
      </div>
    </div>
  );
}
