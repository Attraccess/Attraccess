import { Inject, Logger, UsePipes, ValidationPipe } from '@nestjs/common';

import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';

import { randomUUID } from 'crypto';

import type { IncomingMessage } from 'http';

import { AsyncApi, AsyncApiReceive, AsyncApiSend } from 'nestjs-asyncapi';

import { Server, type WebSocket as WsClient } from 'ws';

import { CompanionAuthHandler } from './companion-auth.handler';

import {
  COMPANION_MAX_BUFFERED_CHUNKS,
  COMPANION_MAX_FRAGMENTS,
  COMPANION_MAX_FRAME_BYTES,
  CompanionConnectionLimits,
} from './companion-connection-limits';

import { CompanionGatewayService } from './companion-gateway.service';
import { CompanionIpadLocks } from './ipad-locks.service';

import {
  CompanionAuthenticateDto,
  CompanionCommandResultDto,
  CompanionRegisterDto,
  CompanionAuthenticatePayload,
  CompanionEventType,
  CompanionSocket,
  CompanionAuthenticatedDto,
  CompanionAutoLogoffChangedDto,
  CompanionDeviceRenamedDto,
  CompanionRegisterResponseDto,
  CompanionUpdateAvailableDto,
  CompanionForegroundAppDto,
  CompanionIdleDto,
  CompanionUsbDeviceDto,
} from './companion.types';

import { PinEventsService } from './pin/pin-events.service';
import { PinPhotoSettingsService } from './pin/pin-photo-settings.service';
import { PinPhotosService } from './pin/pin-photos.service';
import {
  CompanionCameraAccessDto,
  CompanionPinEventAnswerDto,
  CompanionPinEventDto,
  CompanionPinPhotoAnswerDto,
  CompanionPinPhotoDto,
  CompanionPinPhotosChoiceDto,
  CompanionPinPhotoSettingsDto,
} from './pin/pin.dto';
import { COMPANION_DEVICE_STORE, type CompanionDeviceStore } from './companion-device.port';
import { SYSTEM_AUDIT_ACTOR } from '../audit/recorder/audit-event';

import { CompanionAuthenticated } from './companion-authenticated.decorator';

@AsyncApi()
@WebSocketGateway({
  path: '/api/companion/websocket',
  maxPayload: COMPANION_MAX_FRAME_BYTES,
  maxFragments: COMPANION_MAX_FRAGMENTS,
  maxBufferedChunks: COMPANION_MAX_BUFFERED_CHUNKS,
})
export class CompanionGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  protected readonly logger = new Logger(CompanionGateway.name);

  @Inject(CompanionGatewayService)
  protected readonly gatewayService: CompanionGatewayService;

  @Inject(CompanionAuthHandler)
  protected readonly authHandler: CompanionAuthHandler;

  @Inject(CompanionIpadLocks)
  protected readonly ipads: CompanionIpadLocks;

  @Inject(CompanionConnectionLimits)
  protected readonly limits: CompanionConnectionLimits;

  @Inject(PinEventsService)
  protected readonly pinEvents: PinEventsService;

  @Inject(PinPhotosService)
  protected readonly pinPhotos: PinPhotosService;

  @Inject(PinPhotoSettingsService)
  protected readonly pinPhotoSettings: PinPhotoSettingsService;

  @Inject(COMPANION_DEVICE_STORE)
  protected readonly devices: CompanionDeviceStore;

  // ─── Connection lifecycle ─────────────────────────────────────────────────

  /** Set here because the options in the decorator cannot reach this instance; `ws` reads it on every upgrade. */
  public afterInit(server: Server): void {
    server.options.verifyClient = (info, callback) => {
      const status = this.limits.refusal(info.req);
      if (status === null) callback(true);
      else callback(false, status);
    };
  }

  public handleConnection(client: WebSocket, request: IncomingMessage) {
    const id = randomUUID();
    const connection = this.limits.open(client as unknown as WsClient, request);

    const sendEvent = (type: CompanionEventType, payload: unknown = {}) => {
      (client as unknown as { send: (d: string) => void }).send(JSON.stringify({ event: type, data: payload }));
    };

    Object.assign(client, { id, deviceId: null, platform: null, arch: null, connection, sendEvent });
    this.gatewayService.sockets.set(id, client as unknown as CompanionSocket);

    this.logger.log(`Companion client connected: ${id}`);
    this.publishRequestAuthentication(client as unknown as CompanionSocket);
  }

  public handleDisconnect(client: CompanionSocket) {
    const device = client.deviceId === null ? '' : ` (device ${client.deviceId})`;
    const reason = client.connection.closeReason;
    this.logger.log(`Companion client disconnected: ${client.id}${device}${reason ? `: ${reason}` : ''}`);
    client.connection.closed();
    this.gatewayService.socketClosed(client);
  }

  // ─── Client → Server ─────────────────────────────────────────────────────

  // The payload stays an open object in the contract: PCs send none, and their generated client takes no argument here.
  @SubscribeMessage('COMPANION_REGISTER')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @AsyncApiReceive({
    channel: 'COMPANION_REGISTER',
    message: { name: 'COMPANION_REGISTER', payload: Object },
    summary: 'Register a new companion device (first run). An iPad sends { platform: "ipados" }',
  })
  async onRegister(
    @MessageBody() body: CompanionRegisterDto,
    @ConnectedSocket() socket: CompanionSocket,
  ): Promise<void> {
    await this.authHandler.handleRegister(socket, body?.platform);
  }

  @SubscribeMessage('COMPANION_AUTHENTICATE')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @AsyncApiReceive({
    channel: 'COMPANION_AUTHENTICATE',
    message: { name: 'COMPANION_AUTHENTICATE', payload: CompanionAuthenticateDto },
    summary: 'Authenticate with stored device credentials',
  })
  async onAuthenticate(
    @MessageBody() body: CompanionAuthenticateDto,
    @ConnectedSocket() socket: CompanionSocket,
  ): Promise<void> {
    await this.authHandler.handleAuthenticate(socket, (body ?? {}) as CompanionAuthenticatePayload);
  }

  // ─── Server → Client ─────────────────────────────────────────────────────

  @AsyncApiSend({
    channel: 'COMPANION_REQUEST_AUTHENTICATION',
    message: { name: 'COMPANION_REQUEST_AUTHENTICATION', payload: Object },
    summary: 'Server requests the client to authenticate or register',
  })
  protected publishRequestAuthentication(socket: CompanionSocket): void {
    socket.sendEvent(CompanionEventType.COMPANION_REQUEST_AUTHENTICATION, {});
  }

  // ponytail: @AsyncApiSend stubs below — events emitted by CompanionAuthHandler, documented here for AsyncAPI spec

  @AsyncApiSend({
    channel: 'COMPANION_REGISTER_RESPONSE',
    message: { name: 'COMPANION_REGISTER_RESPONSE', payload: CompanionRegisterResponseDto },
    summary: 'Response to COMPANION_REGISTER with assigned credentials',
  })
  protected _specRegisterResponse() {
    /* emitted by CompanionAuthHandler.registerNewDevice */
  }

  @AsyncApiSend({
    channel: 'COMPANION_AUTHENTICATED',
    message: { name: 'COMPANION_AUTHENTICATED', payload: CompanionAuthenticatedDto },
    summary: 'Sent after successful authentication with device info and resources',
  })
  protected _specAuthenticated() {
    /* emitted by CompanionAuthHandler.authenticateExistingDevice */
  }

  @AsyncApiSend({
    channel: 'COMPANION_LOCK_PC',
    message: { name: 'COMPANION_LOCK_PC', payload: Object },
    summary: 'Server instructs the companion to lock the PC. An iPad gets a commandId to answer with',
  })
  protected _specLockPc() {
    /* emitted by CompanionGatewayService.sendLockCommand and, for iPads, sendIpadLock */
  }

  @AsyncApiSend({
    channel: 'COMPANION_UNLOCK_PC',
    message: { name: 'COMPANION_UNLOCK_PC', payload: Object },
    summary: 'Server instructs the companion to unlock the PC. An iPad gets a commandId to answer with',
  })
  protected _specUnlockPc() {
    /* emitted by CompanionGatewayService.sendUnlockCommand and, for iPads, sendIpadLock */
  }

  @AsyncApiSend({
    channel: 'COMPANION_UPDATE_AVAILABLE',
    message: { name: 'COMPANION_UPDATE_AVAILABLE', payload: CompanionUpdateAvailableDto },
    summary: 'Notifies the companion that a new version is available',
  })
  protected _specUpdateAvailable() {
    /* emitted by CompanionAuthHandler.maybeSendUpdateAvailable on connect */
  }

  @AsyncApiSend({
    channel: 'COMPANION_DEVICE_RENAMED',
    message: { name: 'COMPANION_DEVICE_RENAMED', payload: CompanionDeviceRenamedDto },
    summary: 'Notifies the companion that its display name has been changed by an admin',
  })
  protected _specDeviceRenamed() {
    /* emitted by CompanionGatewayService.sendDeviceRenamed */
  }

  @AsyncApiSend({
    channel: 'COMPANION_AUTO_LOGOFF_CHANGED',
    message: { name: 'COMPANION_AUTO_LOGOFF_CHANGED', payload: CompanionAutoLogoffChangedDto },
    summary: 'Notifies the companion that an admin changed the automatic sign-out of its lock screen',
  })
  protected _specAutoLogoffChanged() {
    /* emitted by CompanionGatewayService.sendAutoLogoffChanged */
  }

  @SubscribeMessage('COMPANION_COMMAND_RESULT')
  @CompanionAuthenticated()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @AsyncApiReceive({
    channel: 'COMPANION_COMMAND_RESULT',
    message: { name: 'COMPANION_COMMAND_RESULT', payload: CompanionCommandResultDto },
    summary: 'An iPad says whether it locked or unlocked as told; PCs do not answer',
  })
  async onCommandResult(
    @MessageBody() body: CompanionCommandResultDto,
    @ConnectedSocket() socket: CompanionSocket,
  ): Promise<void> {
    await this.ipads.answered(socket.deviceId as number, body);
  }

  // `unknown`: the service checks the body itself, because every event needs an answer, also one it cannot read.
  @SubscribeMessage('COMPANION_PIN_EVENT')
  @CompanionAuthenticated()
  @AsyncApiReceive({
    channel: 'COMPANION_PIN_EVENT',
    message: { name: 'COMPANION_PIN_EVENT', payload: CompanionPinEventDto },
    summary:
      'Something somebody did with the PIN, for the audit log. Only to servers that say pinEvents at the sign-in',
  })
  async onPinEvent(@MessageBody() body: unknown, @ConnectedSocket() socket: CompanionSocket): Promise<void> {
    const answer = await this.pinEvents.report(socket.deviceId as number, body);
    if (answer) this.answer(socket, CompanionEventType.COMPANION_PIN_EVENT_ANSWER, answer);
  }

  @SubscribeMessage('COMPANION_PIN_PHOTO')
  @CompanionAuthenticated()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @AsyncApiReceive({
    channel: 'COMPANION_PIN_PHOTO',
    message: { name: 'COMPANION_PIN_PHOTO', payload: CompanionPinPhotoDto },
    summary: 'An iPad has a photo of a recorded wrong PIN and asks to upload it, or says why it has none',
  })
  async onPinPhoto(
    @MessageBody() body: CompanionPinPhotoDto,
    @ConnectedSocket() socket: CompanionSocket,
  ): Promise<void> {
    const answer = await this.pinPhotos.offered(socket.deviceId as number, body);
    this.answer(socket, CompanionEventType.COMPANION_PIN_PHOTO_ANSWER, answer);
  }

  @SubscribeMessage('COMPANION_PIN_PHOTOS_CHOICE')
  @CompanionAuthenticated()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @AsyncApiReceive({
    channel: 'COMPANION_PIN_PHOTOS_CHOICE',
    message: { name: 'COMPANION_PIN_PHOTOS_CHOICE', payload: CompanionPinPhotosChoiceDto },
    summary: 'Whether an iPad takes photos after a wrong PIN, as answered during its setup',
  })
  async onPinPhotosChoice(
    @MessageBody() { photos }: CompanionPinPhotosChoiceDto,
    @ConnectedSocket() socket: CompanionSocket,
  ): Promise<void> {
    await this.pinPhotoSettings.choose(socket.deviceId as number, photos, SYSTEM_AUDIT_ACTOR, { first: true });
  }

  @SubscribeMessage('COMPANION_CAMERA_ACCESS')
  @CompanionAuthenticated()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @AsyncApiReceive({
    channel: 'COMPANION_CAMERA_ACCESS',
    message: { name: 'COMPANION_CAMERA_ACCESS', payload: CompanionCameraAccessDto },
    summary: 'An iPad says whether its app may use the camera',
  })
  async onCameraAccess(
    @MessageBody() { access }: CompanionCameraAccessDto,
    @ConnectedSocket() socket: CompanionSocket,
  ): Promise<void> {
    await this.devices.setCameraAccess(socket.deviceId as number, access);
  }

  @AsyncApiSend({
    channel: 'COMPANION_PIN_EVENT_ANSWER',
    message: { name: 'COMPANION_PIN_EVENT_ANSWER', payload: CompanionPinEventAnswerDto },
    summary: 'What became of a COMPANION_PIN_EVENT',
  })
  protected _specPinEventAnswer() {
    /* emitted by onPinEvent */
  }

  @AsyncApiSend({
    channel: 'COMPANION_PIN_PHOTO_ANSWER',
    message: { name: 'COMPANION_PIN_PHOTO_ANSWER', payload: CompanionPinPhotoAnswerDto },
    summary: 'What an iPad does with the photo of a COMPANION_PIN_PHOTO',
  })
  protected _specPinPhotoAnswer() {
    /* emitted by onPinPhoto */
  }

  @AsyncApiSend({
    channel: 'COMPANION_PIN_PHOTOS_CHANGED',
    message: { name: 'COMPANION_PIN_PHOTOS_CHANGED', payload: CompanionPinPhotoSettingsDto },
    summary: 'Tells an iPad what decides about photos after a wrong PIN, whenever it changes',
  })
  protected _specPinPhotosChanged() {
    /* emitted by CompanionGatewayService.sendPinPhotoSettings */
  }

  /** The app may be gone by now; it then asks again. */
  private answer(socket: CompanionSocket, type: CompanionEventType, payload: unknown): void {
    if (this.gatewayService.sockets.has(socket.id)) socket.sendEvent(type, payload);
  }

  @SubscribeMessage('COMPANION_IDLE')
  @CompanionAuthenticated()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @AsyncApiReceive({
    channel: 'COMPANION_IDLE',
    message: { name: 'COMPANION_IDLE', payload: CompanionIdleDto },
    summary: 'Companion reports that the machine has become idle',
  })
  onIdle(@MessageBody() body: CompanionIdleDto, @ConnectedSocket() socket: CompanionSocket): void {
    this.gatewayService.handleIdleEvent(socket.deviceId as number, body);
  }

  @SubscribeMessage('COMPANION_ACTIVE')
  @CompanionAuthenticated()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @AsyncApiReceive({
    channel: 'COMPANION_ACTIVE',
    message: { name: 'COMPANION_ACTIVE', payload: CompanionIdleDto },
    summary: 'Companion reports that the machine has become active after being idle',
  })
  onActive(@MessageBody() body: CompanionIdleDto, @ConnectedSocket() socket: CompanionSocket): void {
    this.gatewayService.handleActiveEvent(socket.deviceId as number, body);
  }

  @SubscribeMessage('COMPANION_FOREGROUND_APP')
  @CompanionAuthenticated()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @AsyncApiReceive({
    channel: 'COMPANION_FOREGROUND_APP',
    message: { name: 'COMPANION_FOREGROUND_APP', payload: CompanionForegroundAppDto },
    summary: 'Companion reports the currently focused foreground application',
  })
  onForegroundApp(@MessageBody() body: CompanionForegroundAppDto, @ConnectedSocket() socket: CompanionSocket): void {
    this.gatewayService.handleForegroundAppEvent(socket.deviceId as number, body);
  }

  @SubscribeMessage('COMPANION_USB_CONNECTED')
  @CompanionAuthenticated()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @AsyncApiReceive({
    channel: 'COMPANION_USB_CONNECTED',
    message: { name: 'COMPANION_USB_CONNECTED', payload: CompanionUsbDeviceDto },
    summary: 'Companion reports that a USB device was connected',
  })
  onUsbConnected(@MessageBody() body: CompanionUsbDeviceDto, @ConnectedSocket() socket: CompanionSocket): void {
    this.gatewayService.handleUsbConnectedEvent(socket.deviceId as number, body);
  }

  @SubscribeMessage('COMPANION_USB_DISCONNECTED')
  @CompanionAuthenticated()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @AsyncApiReceive({
    channel: 'COMPANION_USB_DISCONNECTED',
    message: { name: 'COMPANION_USB_DISCONNECTED', payload: CompanionUsbDeviceDto },
    summary: 'Companion reports that a USB device was disconnected',
  })
  onUsbDisconnected(@MessageBody() body: CompanionUsbDeviceDto, @ConnectedSocket() socket: CompanionSocket): void {
    this.gatewayService.handleUsbDisconnectedEvent(socket.deviceId as number, body);
  }
}
