import { Inject, Injectable, Logger } from '@nestjs/common';
import type { CompanionDeviceRecord } from '@attraccess/application-models';
import * as semver from 'semver';
import { CompanionService } from './companion.service';
import { CompanionGatewayService } from './companion-gateway.service';
import { isIpad } from './ipad';
import { CompanionIpadLocks } from './ipad-locks.service';
import { PinPhotoSettingsService } from './pin/pin-photo-settings.service';
import {
  CompanionAuthenticatedDto,
  CompanionAuthenticatePayload,
  CompanionEventType,
  CompanionSocket,
} from './companion.types';

/** The largest id the database can hold. */
const MAX_ID = 2_147_483_647;

@Injectable()
export class CompanionAuthHandler {
  private readonly logger = new Logger(CompanionAuthHandler.name);

  @Inject(CompanionService)
  private readonly service: CompanionService;

  @Inject(CompanionGatewayService)
  private readonly gatewayService: CompanionGatewayService;

  @Inject(CompanionIpadLocks)
  private readonly ipads: CompanionIpadLocks;

  @Inject(PinPhotoSettingsService)
  private readonly pinPhotos: PinPhotoSettingsService;

  /** Over a limit there is no reply: an unregistered app tries again on its next connection. */
  public async handleRegister(socket: CompanionSocket, platform?: string): Promise<void> {
    if (socket.deviceId !== null) return;
    await socket.connection.attempt((signal) => this.registerNewDevice(socket, signal, platform));
  }

  /** One answer per connection. Apps sign in once, so repeated sign-ins must not keep the token checks busy. */
  public async handleAuthenticate(socket: CompanionSocket, payload: CompanionAuthenticatePayload): Promise<void> {
    if (socket.connection.signInAnswered) return;
    await socket.connection.attempt((signal) => this.authenticateExistingDevice(socket, payload, signal));
  }

  private async registerNewDevice(socket: CompanionSocket, signal: AbortSignal, platform?: string): Promise<void> {
    const giveBack = socket.connection.reserveRegistration();
    if (!giveBack) return;
    this.logger.debug('Registering new companion device');
    const { device, token } = await this.service.createDevice(signal, platform).catch((error: unknown) => {
      giveBack();
      throw error;
    });

    const pinPhotos = isIpad(platform) ? await this.pinPhotos.forApp(device) : undefined;
    this.gatewayService.deviceConnected(socket, device);
    // From here on it hears when the server allows or forbids photos: its setup asks about them.
    socket.platform = platform ?? null;
    socket.connection.signedIn();
    socket.sendEvent(CompanionEventType.COMPANION_REGISTER_RESPONSE, {
      id: device.id,
      token,
      ...(pinPhotos && { pinPhotos }),
    });
    // Not awaited: a sign-in that arrives meanwhile would be ignored.
    if (pinPhotos) void this.pinPhotos.catchUp(device.id, pinPhotos);
    this.logger.log(`New companion device registered with id ${device.id}`);
  }

  private async authenticateExistingDevice(
    socket: CompanionSocket,
    payload: CompanionAuthenticatePayload,
    signal: AbortSignal,
  ): Promise<void> {
    const { id, token, platform, arch, appVersion } = payload;
    if (!id || id < 1 || id > MAX_ID || !token) return this.refuseSignIn(socket);
    this.logger.debug(`Authenticating companion device ${id}`);

    const device = await this.service.findById(id);
    if (!device) {
      this.logger.warn(`No companion device found for id ${id}`);
      return this.refuseSignIn(socket);
    }

    const valid = await this.service.verifyToken(device, token, signal);
    signal.throwIfAborted();
    // Before anything else can fail, so that no error leads to another token check.
    socket.connection.signInAnswered = true;
    if (!valid) {
      this.logger.warn(`Invalid token for companion device ${id}`);
      return this.refuseSignIn(socket);
    }

    await this.service.touchLastConnection(device, appVersion, {
      platform,
      canLock: payload.canLock,
      cameraAccess: payload.cameraAccess,
    });
    socket.platform = platform ?? device.platform ?? null;
    socket.arch = arch ?? null;

    const resources = await this.gatewayService.getResourcesForDevice(device.id);
    if (isIpad(socket.platform)) {
      const pinPhotos = await this.pinPhotos.forApp(device);
      await this.ipads.signIn(socket, device.id, (state) =>
        state
          ? this.welcome(socket, device, resources, { ...state, pinPhotos })
          : this.deletedMeanwhile(socket, device.id),
      );
      void this.pinPhotos.catchUp(device.id, pinPhotos);
      return;
    }
    this.gatewayService.deviceConnected(socket, device);
    const locked = await this.lockedNow(socket, device);
    if (locked === null) return this.deletedMeanwhile(socket, device.id);
    this.welcome(socket, device, resources, { locked });
    await this.maybeSendUpdateAvailable(socket, payload);
  }

  private welcome(
    socket: CompanionSocket,
    device: CompanionDeviceRecord,
    resources: CompanionAuthenticatedDto['resources'],
    state: Pick<CompanionAuthenticatedDto, 'locked' | 'commandId' | 'pinPhotos'>,
  ): void {
    socket.connection.signedIn();
    const answer: CompanionAuthenticatedDto = {
      deviceId: device.id,
      name: device.name,
      resources,
      ...state,
      autoLogoffSeconds: device.autoLogoffSeconds,
      pinEvents: true,
    };
    socket.sendEvent(CompanionEventType.COMPANION_AUTHENTICATED, answer);
    this.logger.log(`Companion device ${device.id} authenticated successfully`);
  }

  private deletedMeanwhile(socket: CompanionSocket, id: number): void {
    this.logger.warn(`Companion device ${id} was deleted while it signed in`);
    this.refuseSignIn(socket);
    this.gatewayService.disconnectDevice(id);
    this.gatewayService.deviceRemoved(id);
  }

  private refuseSignIn(socket: CompanionSocket): void {
    socket.connection.signInAnswered = true;
    socket.sendEvent(CompanionEventType.COMPANION_UNAUTHORIZED, { message: 'PLEASE_REREGISTER' });
  }

  /**
   * A command that came before the PC counted as connected was only stored, after `device` was read. Null when the PC
   * was deleted meanwhile: whoever deleted it could not close this connection before it belonged to the PC.
   */
  private async lockedNow(
    socket: CompanionSocket,
    device: Pick<CompanionDeviceRecord, 'id' | 'locked'>,
  ): Promise<boolean | null> {
    const current = await this.service.findById(device.id);
    if (!current) return null;
    const { locked } = current;
    // A command sent while that was read is newer.
    if (socket.toldLocked !== undefined) return socket.toldLocked;
    if (locked !== device.locked) this.gatewayService.lockTakenOver(device.id, locked);
    return locked;
  }

  private async maybeSendUpdateAvailable(
    socket: CompanionSocket,
    { platform, arch, appVersion, updateExtension }: CompanionAuthenticatePayload,
  ): Promise<void> {
    if (!platform || !appVersion) return;
    // The server ships macOS updates as ZIPs. Older macOS clients install from a DMG and do not send updateExtension:
    // they would save the ZIP as .dmg, fail to mount it and retry on every reconnect, so they need one manual reinstall.
    if (platform === 'darwin' && updateExtension !== '.zip') return;

    const manifest = this.service.getManifest();
    // Use semver.gt so equal/newer-client versions and invalid strings all skip the update,
    // preventing forced downgrades during rolling deploys.
    if (!manifest || !semver.valid(appVersion) || !semver.gt(manifest.version, appVersion)) return;

    // A binary for another processor type cannot run. Older clients send no arch and get the platform's first one.
    const entry = manifest.platforms.find((p) => p.platform === platform && (!arch || p.arch === arch));
    if (!entry) return;

    socket.sendEvent(CompanionEventType.COMPANION_UPDATE_AVAILABLE, {
      version: manifest.version,
      downloadUrl: `/api/companion/download/${entry.platform}/${entry.arch}`,
      ...(entry.sha256 ? { sha256: entry.sha256 } : {}),
      ...(manifest.signedRelease ? { signedRelease: manifest.signedRelease } : {}),
    });
  }
}
