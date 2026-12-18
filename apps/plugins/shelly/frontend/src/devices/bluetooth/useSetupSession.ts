// Drives one Bluetooth setup: choose a device, read its info, run the steps.
// Owns the BLE connection and drops it on finish, failure, reset and unmount.
// The passwords only pass through `run`; no state keeps them. The Wi-Fi password
// goes to the device only. The admin password goes to the device and, once the
// device is registered, to Attraccess, which checks it against the device and
// stores it encrypted so the device is ready to use without another prompt.
import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useCallback, useEffect, useRef, useState } from 'react';
import { addDevice, listDevices, storeAdminPassword, type ShellyDevice } from '../../api';
import { useShellyTranslations } from '../../i18n';
import { SetupStepError, type SetupStep } from '../../bluetooth/errors';
import {
  getDeviceInfo,
  runSetup,
  type BleDeviceInfo,
  type SetupOutcome,
  type WifiChoice,
} from '../../bluetooth/provisioning';
import type { AuthenticatingRpc } from '../../bluetooth/rpc';
import { connectShellyOverBle, isChooserCancelled, type ShellyBleConnection } from '../../bluetooth/webBluetooth';
import { describeConnectError, describeSetupError, type SetupFailure } from './describeSetupError';

export type StepStatus = 'pending' | 'running' | 'done' | 'skipped' | 'failed';

export type StepStatuses = Partial<Record<SetupStep, StepStatus>>;

export interface SetupFormValues {
  wifi: WifiChoice;
  adminPassword: string;
  name: string;
  disableBluetooth: boolean;
}

export type SetupPhase =
  | { kind: 'start'; error?: string }
  | { kind: 'connecting' }
  | { kind: 'form'; info: BleDeviceInfo; advertisedName: string; rpc: AuthenticatingRpc }
  | { kind: 'running'; info: BleDeviceInfo; disableBluetooth: boolean; statuses: StepStatuses }
  | { kind: 'failed'; info: BleDeviceInfo; disableBluetooth: boolean; statuses: StepStatuses; failure: SetupFailure }
  | {
      kind: 'done';
      info: BleDeviceInfo;
      outcome: SetupOutcome;
      name: string;
      passwordStored: boolean;
      /** The host's name of the registered device; null while it has not answered or was not registered. */
      hardwareId: string | null;
    };

/**
 * Adds the device; an address that is in the registry already is reported, not thrown. Returns the id of the device
 * at that address either way (null if it cannot be found), so its admin password can be stored.
 */
async function register(input: {
  ipAddress: string;
  name: string;
}): Promise<{ result: 'added' | 'alreadyRegistered'; deviceId: number | null }> {
  try {
    return { result: 'added', deviceId: (await addDevice(input)).id ?? null };
  } catch (err) {
    if (err instanceof PluginApiError && err.status === 409) {
      return { result: 'alreadyRegistered', deviceId: await findDeviceId(input.ipAddress) };
    }
    throw err;
  }
}

async function findDevice(ipAddress: string): Promise<ShellyDevice | null> {
  try {
    return (await listDevices()).find((device) => device.ipAddress === ipAddress) ?? null;
  } catch {
    return null;
  }
}

async function findDeviceId(ipAddress: string): Promise<number | null> {
  return (await findDevice(ipAddress))?.id ?? null;
}

/**
 * Stores the admin password for the registered device. Best effort: the device is set up either way, and a password
 * that could not be stored is entered later in the device's admin password settings.
 */
async function storePassword(deviceId: number | null, password: string): Promise<boolean> {
  if (deviceId === null) return false;
  try {
    await storeAdminPassword(deviceId, password);
    return true;
  } catch {
    return false;
  }
}

export function useSetupSession(onRegistered: () => void) {
  const { t } = useShellyTranslations();
  const [phase, setPhase] = useState<SetupPhase>({ kind: 'start' });
  const connection = useRef<ShellyBleConnection | null>(null);
  const mounted = useRef(true);

  const disconnect = useCallback(() => {
    connection.current?.disconnect();
    connection.current = null;
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      disconnect();
    };
  }, [disconnect]);

  const reset = useCallback(() => {
    disconnect();
    setPhase({ kind: 'start' });
  }, [disconnect]);

  const connect = useCallback(async () => {
    setPhase({ kind: 'connecting' });
    try {
      const conn = await connectShellyOverBle();
      // The panel may have gone while the chooser was open; never keep that link.
      if (!mounted.current) return conn.disconnect();
      connection.current = conn;
      const info = await getDeviceInfo(conn.rpc);
      setPhase({ kind: 'form', info, advertisedName: conn.advertisedName, rpc: conn.rpc });
    } catch (err) {
      disconnect();
      // Closing the browser chooser is not an error.
      setPhase(isChooserCancelled(err) ? { kind: 'start' } : { kind: 'start', error: describeConnectError(err, t) });
    }
  }, [disconnect, t]);

  const run = useCallback(
    async (info: BleDeviceInfo, values: SetupFormValues) => {
      const conn = connection.current;
      if (!conn) return setPhase({ kind: 'start' });
      const statuses: StepStatuses = {};
      const base = { info, disableBluetooth: values.disableBluetooth };
      setPhase({ kind: 'running', ...base, statuses: {} });
      let registered = false;
      let passwordStored = false;
      // runSetup hands this only the address and name. The admin password comes from the form values here, and the
      // Wi-Fi password is never part of what is sent to Attraccess.
      const registerAndStorePassword = async (input: { ipAddress: string; name: string }) => {
        const { result, deviceId } = await register(input);
        passwordStored = await storePassword(deviceId, values.adminPassword);
        return result;
      };
      try {
        const outcome = await runSetup(
          conn.rpc,
          {
            info,
            adminPassword: values.adminPassword,
            wifi: values.wifi,
            name: values.name,
            disableBluetooth: values.disableBluetooth,
            register: registerAndStorePassword,
          },
          {
            onStep: (step, status) => {
              statuses[step] = status;
              if (step === 'register' && status === 'done') registered = true;
              setPhase({ kind: 'running', ...base, statuses: { ...statuses } });
            },
          },
        );
        // Storing the password probed the device, so it has told its hardware ID by now.
        const hardwareId = outcome.ipAddress ? ((await findDevice(outcome.ipAddress))?.hardwareId ?? null) : null;
        if (mounted.current) setPhase({ kind: 'done', info, outcome, name: values.name, passwordStored, hardwareId });
      } catch (err) {
        if (err instanceof SetupStepError) statuses[err.step] = 'failed';
        setPhase({
          kind: 'failed',
          ...base,
          statuses: { ...statuses },
          failure: describeSetupError(err, t, { protectedDevice: Boolean(info.auth_en) }),
        });
      } finally {
        disconnect();
        if (registered) onRegistered();
      }
    },
    [disconnect, onRegistered, t],
  );

  return { phase, connect, run, reset };
}
