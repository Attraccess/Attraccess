/** Everything that can be known before a controller is changed. Both "Continue" and the start of a setup run it. */
import type { MqttServerConnectionConfig } from '@attraccess/plugins-backend-sdk';
import { CC100_DIGITAL_PROFILE_ID } from '../../shared/hardware-profile';
import type { SetupCredentials } from '../../shared/setup';
import type { WagoService } from '../controllers/service';
import { CC100_SUPPORTED_FIRMWARE_TEXT, readCc100Identity } from '../host/firmware-identity';
import type { WagoRuntimeArtifactsService } from '../runtime/artifacts/service';
import type { CommissioningOperationGuard } from '../runtime/operation-guard';
import { probeSshServer, scanHostKey, type ScannedHostKey } from '../ssh/host-identity';
import { ControllerCommandError, type SshTarget } from '../ssh/session';
import { brokerTarget, setupBroker } from './broker';
import { SetupError, setupError } from './failure';
import { openRoot, runOn } from './login';
import { isPrivateIpv4 } from './model';
import { isWagoController } from './recognise';
import { ownLogins, type SetupServices } from './records';
import { precheckScript } from './scripts';

export interface CheckServices extends SetupServices {
  wago: WagoService;
  artifacts: WagoRuntimeArtifactsService;
}

export interface Checked {
  login: SshTarget;
  key: ScannedHostKey;
  model: string;
  /** `31` or `32`. */
  firmware: string;
  broker: MqttServerConnectionConfig;
  /** The hardware ID of the earlier management, when this controller is taken over. */
  hardwareId: string | null;
}

/** The name of the registered controller Attraccess manages at this address. */
export async function registeredAt({ storage }: SetupServices, address: string): Promise<string | null> {
  const accesses = await storage.managedAccess.find({ where: { host: address, state: 'managed' } });
  for (const access of accesses) {
    const controller = access.controllerId ? await storage.controllers.get(access.controllerId) : null;
    if (controller?.trustState === 'claimed') return controller.name ?? controller.hardwareId;
  }
  return null;
}

async function assertWago(address: string): Promise<void> {
  if (!isPrivateIpv4(address)) throw new SetupError('controller-unreachable');
  if (await isWagoController(address)) return;
  // Every controller of this kind answers on SSH, so a silent address is not a wrong device but no device.
  await probeSshServer(address).catch(() => {
    throw new SetupError('controller-unreachable');
  });
  throw new SetupError('not-a-wago-controller');
}

const identityIn = (output: string) => readCc100Identity(/^IDENTITY\n([\s\S]*?)END_IDENTITY$/m.exec(output)?.[1] ?? '');
const firmwareNumber = (firmware: string) => /\((\d+)\)$/.exec(firmware)?.[1] ?? CC100_SUPPORTED_FIRMWARE_TEXT;

export async function identify(login: SshTarget, script: string) {
  const output = await runOn(login, script, { timeoutMs: 2 * 60_000 }).catch((error) => {
    // The script prints the identity first, so a later check that fails still says which controller it was.
    const known = error instanceof ControllerCommandError ? identityIn(error.output) : null;
    if (known?.status !== 'supported') throw error;
    const failure = setupError(error);
    failure.controller = { model: known.model, firmware: firmwareNumber(known.firmware) };
    throw failure;
  });
  const identity = identityIn(output);
  if (identity.status === 'unsupported-firmware') throw new SetupError('unsupported-firmware');
  if (identity.status !== 'supported') throw new SetupError('unsupported-model');
  return { model: identity.model, firmware: firmwareNumber(identity.firmware) };
}

export async function checkController(
  services: CheckServices,
  credentials: SetupCredentials & { setupKey?: string | null },
  onlyServerId: number | undefined,
  guard: CommissioningOperationGuard,
): Promise<Checked> {
  const { context, storage, wago, artifacts, managed } = services;
  const { address } = credentials;
  await assertWago(address);
  const broker = await setupBroker(context, (await wago.getSettings()).defaultMqttServerId, onlyServerId);
  const release = await artifacts.current().catch(() => null);
  if (!release) throw new SetupError('runtime-missing');
  const key = await scanHostKey(address).catch((error) => {
    throw setupError(error, 'controller-unreachable');
  });
  const own = await ownLogins(context, storage, address, key.fingerprint);
  const login = await openRoot(
    {
      host: address,
      fingerprint: key.fingerprint,
      setupKey: credentials.setupKey,
      retained: own.retained,
      supplied: credentials.password
        ? { username: credentials.username?.trim() || 'root', password: credentials.password }
        : undefined,
    },
    managed,
    guard,
  );
  const identity = await identify(login, precheckScript(release.bytes, brokerTarget(broker)));
  const models: readonly string[] | undefined = 'manifest' in release ? release.manifest.hardware.models : undefined;
  if (models && !models.includes(identity.model)) throw new SetupError('unsupported-model');
  return { login, key, ...identity, broker, hardwareId: own.hardwareId };
}

export const releaseProfile = (release: object) =>
  'manifest' in release
    ? (release as { manifest: { hardware: { profile: typeof CC100_DIGITAL_PROFILE_ID } } }).manifest.hardware.profile
    : CC100_DIGITAL_PROFILE_ID;
