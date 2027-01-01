/** Everything that can be known before a controller is changed. Both "Continue" and the start of a setup run it. */
import type { MqttServerConnectionConfig } from '@attraccess/plugins-backend-sdk';
import { CC100_DIGITAL_PROFILE_ID } from '../../shared/hardware-profile';
import { isPrivateIpv4 } from '../../shared/private-address';
import type { WagoService } from '../controllers/service';
import { CC100_SUPPORTED_FIRMWARE_TEXT, readCc100Identity } from '../host/firmware-identity';
import type { WagoRuntimeArtifactsService } from '../runtime/artifacts/service';
import type { CommissioningOperationGuard } from '../runtime/operation-guard';
import { isPlaceholderHostKey, probeSshServer, scanHostKey, type ScannedHostKey } from '../ssh/host-identity';
import { ControllerCommandError, type SshTarget } from '../ssh/session';
import type { WagoCommissioningSessionRow } from '../storage';
import { brokerTarget, setupBroker } from './broker';
import { SetupError, setupError } from './failure';
import { openRoot, runOn } from './login';
import type { TemporarySshCredential } from './model';
import { isWagoController } from './recognise';
import { ownLogins, type SetupServices } from './records';
import { precheckScript } from './scripts';

export interface CheckServices extends SetupServices {
  wago: WagoService;
  artifacts: WagoRuntimeArtifactsService;
}

/** An earlier setup of this address that did not finish, and the key its controller may still accept. */
export interface UnfinishedSetup {
  open: WagoCommissioningSessionRow | null;
  setupKey: string | null;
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

/**
 * The name of the registered controller at this address, or with this host key when it got another address. `unfinished`
 * is the earlier setup that may continue: the controller it was setting up is not in the way.
 */
export async function registeredAt(
  { storage }: SetupServices,
  address: string,
  fingerprint?: string,
  unfinished?: WagoCommissioningSessionRow | null,
  /** The registered controller that is set up again. */
  againId?: number,
): Promise<string | null> {
  const where = [{ host: address }, ...(fingerprint && !isPlaceholderHostKey(fingerprint) ? [{ fingerprint }] : [])];
  for (const access of await storage.managedAccess.find({ where: { or: where } })) {
    if (access.state === 'retired' || !access.controllerId || access.sessionId === unfinished?.id) continue;
    if (access.controllerId === againId) continue;
    const controller = await storage.controllers.get(access.controllerId);
    if (controller?.trustState === 'claimed' && controller.hardwareId !== unfinished?.hardwareId)
      return controller.name ?? controller.hardwareId;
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

export async function identify(login: SshTarget, script: string, signal?: AbortSignal) {
  const output = await runOn(login, script, { timeoutMs: 2 * 60_000, signal }).catch((error) => {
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

/**
 * The registered controller that is set up again. It must show the host key Attraccess last knew it by, if it knows one:
 * otherwise another controller answers at this address.
 */
async function assertSameController(
  { storage }: SetupServices,
  again: { id: number; hardwareId: string },
  fingerprint: string,
): Promise<void> {
  const newest = { field: 'sessionId', direction: 'desc' } as const;
  const access = await storage.managedAccess.findOne({ where: { controllerId: again.id }, orderBy: [newest] });
  const setup = await storage.commissioningSessions.findOne({
    where: { hardwareId: again.hardwareId, state: 'completed' },
    orderBy: [{ field: 'id', direction: 'desc' }],
  });
  const known = access?.fingerprint ?? setup?.hostKeyFingerprint;
  // The public placeholder key, which a controller has after a factory reset, tells nothing either way.
  if (known && ![known, fingerprint].some(isPlaceholderHostKey) && known !== fingerprint)
    throw new SetupError('controller-changed');
}

export async function checkController(
  services: CheckServices,
  address: string,
  passwords: TemporarySshCredential[],
  { open, setupKey }: UnfinishedSetup,
  onlyServerId: number | undefined,
  guard: CommissioningOperationGuard,
  againId?: number,
): Promise<Checked> {
  const { context, storage, wago, artifacts, access } = services;
  const again = againId === undefined ? null : await storage.controllers.get(againId);
  if (againId !== undefined && !again) throw new SetupError('controller-changed');
  if (await registeredAt(services, address, undefined, open, againId)) throw new SetupError('already-set-up');
  await assertWago(address);
  const broker = await setupBroker(context, (await wago.getSettings()).defaultMqttServerId, onlyServerId);
  const release = await artifacts.current().catch(() => null);
  if (!release) throw new SetupError('runtime-missing');
  const key = await scanHostKey(address).catch((error) => {
    throw setupError(error, 'controller-unreachable');
  });
  if (await registeredAt(services, address, key.fingerprint, open, againId)) throw new SetupError('already-set-up');
  if (again) await assertSameController(services, again, key.fingerprint);
  const own = await ownLogins(access, storage, { host: address, fingerprint: key.fingerprint, setupId: open?.id });
  const login = await openRoot(
    {
      host: address,
      fingerprint: key.fingerprint,
      setupKey,
      retained: own.retained,
      passwords,
    },
    access,
    guard,
  );
  const identity = await identify(login, precheckScript(release.bytes, brokerTarget(broker)), guard.signal);
  const models: readonly string[] | undefined = 'manifest' in release ? release.manifest.hardware.models : undefined;
  if (models && !models.includes(identity.model)) throw new SetupError('unsupported-model');
  // Set up again, it stays the same device with its name, configuration and flows.
  return { login, key, ...identity, broker, hardwareId: again?.hardwareId ?? own.hardwareId };
}

export const releaseProfile = (release: object) =>
  'manifest' in release
    ? (release as { manifest: { hardware: { profile: typeof CC100_DIGITAL_PROFILE_ID } } }).manifest.hardware.profile
    : CC100_DIGITAL_PROFILE_ID;
