// Locking and unlocking iPads. Unlike a PC, an iPad runs the app only while somebody looks at it, and iPadOS may refuse
// the lock: a command counts only once the app answered it.
import { IPAD_REASONS } from '@attraccess/application-models';
import type { DeviceActionResult } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { randomUUID } from 'crypto';
import {
  ResourceUsageLifecycleAbortedEvent,
  ResourceUsageSessionEndedEvent,
} from '../resources/usage/events/resource-usage.events';
import { COMPANION_DEVICE_STORE, type CompanionDeviceStore } from './companion-device.port';
import { CompanionGatewayService } from './companion-gateway.service';
import type { CompanionCommandResultDto, CompanionSocket } from './companion.types';
import { IPAD_ANSWER_MS } from './ipad-answer-time';

/** A crash of another instance takes a session change back without anybody here hearing of it. */
export const IPAD_SYNC_MS = 30_000;
/** Commands of an iPad an answer is still recognised for. */
const REMEMBERED_COMMANDS = 10;

type Command = {
  id: string;
  locked: boolean;
  /**
   * The stored state to go back to when the iPad refuses; absent when the session change decides that, and once the
   * iPad answered.
   */
  before?: boolean;
  /** Somebody waits for the answer. */
  settle?: (result: DeviceActionResult) => void;
};

/** What the app says when it refuses, as the reason people read. */
const REFUSALS = { not_permitted: IPAD_REASONS.notPermitted, override: IPAD_REASONS.override } as const;

/** Only a session change has to be tried again: any other command stays stored for when the app opens. */
const notOpen = (outcome: 'unreachable' | 'unconfirmed', sessionChangeId?: string): DeviceActionResult => ({
  outcome,
  reason: sessionChangeId === undefined ? IPAD_REASONS.onceOpened : IPAD_REASONS.notOpen,
  data: { delivered: outcome === 'unconfirmed' },
});

@Injectable()
export class CompanionIpadLocks implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CompanionIpadLocks.name);
  private readonly turns = new Map<number, Promise<unknown>>();
  private readonly commands = new Map<number, Command[]>();
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(COMPANION_DEVICE_STORE) private readonly devices: CompanionDeviceStore,
    private readonly gateway: CompanionGatewayService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.syncAll(), IPAD_SYNC_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /**
   * Locks or unlocks the iPad and waits for its answer. The state is stored first, for an iPad whose app is not open;
   * with `sessionChangeId` it is the state only while that session change runs, and stays only if the change does.
   */
  async command(deviceId: number, locked: boolean, sessionChangeId?: string): Promise<DeviceActionResult> {
    const deadline = Date.now() + IPAD_ANSWER_MS;
    return this.inTurn(deviceId, async () => {
      const last = this.commands.get(deviceId)?.at(-1);
      const stored = (await this.devices.findDevice(deviceId))?.locked;
      // The same command that nobody answered stored a state the iPad never had.
      const before = last?.locked === locked ? (last.before ?? stored) : stored;
      await this.devices.setLocked(deviceId, locked, sessionChangeId);
      const command = this.remember(deviceId, locked, sessionChangeId === undefined ? before : undefined);
      if (!this.gateway.sendIpadLock(deviceId, locked, command.id)) {
        return { answer: notOpen('unreachable', sessionChangeId) };
      }
      return { answer: this.answerTo(command, deadline - Date.now(), notOpen('unconfirmed', sessionChangeId)) };
    }).then(({ answer }) => answer);
  }

  /** The app answered. Only the device a command went to can answer it, and only while somebody still waits for it. */
  async answered(deviceId: number, { commandId, result, reason }: CompanionCommandResultDto): Promise<void> {
    await this.inTurn(deviceId, async () => {
      const commands = this.commands.get(deviceId) ?? [];
      const command = commands.find(({ id }) => id === commandId);
      if (!command) return this.logger.warn(`iPad ${deviceId} answered a command it was not sent`);
      const refused = result === 'refused';
      if (!refused && (result === 'locked') !== command.locked) {
        return this.logger.warn(`iPad ${deviceId} is ${result} after it was told the opposite`);
      }
      const isLatest = commands.at(-1) === command;
      if (!refused) this.gateway.ipadReported(deviceId, command.locked);
      else if (command.locked) this.gateway.ipadReported(deviceId, false);
      if (command.locked && (!refused || reason === 'not_permitted')) await this.noteCanLock(deviceId, !refused);
      // Nobody may take a refused lock for one that is still to come.
      if (refused && isLatest && command.before !== undefined) {
        await this.devices.setLocked(deviceId, command.before);
        this.gateway.ipadTold(deviceId, command.before);
      }
      // A lock that is lost after it was confirmed stays wanted: the app says so with the same ID.
      command.before = undefined;
      command.settle?.(
        refused
          ? { outcome: 'rejected', reason: REFUSALS[reason ?? 'not_permitted'], data: { delivered: true } }
          : { outcome: 'confirmed', data: { delivered: true } },
      );
    });
  }

  /**
   * The app signs in: from here on its connection is the one of the iPad. `welcome` gets the state it is meant to be in
   * and the ID to answer with; null when the iPad was deleted meanwhile.
   */
  async signIn(
    socket: CompanionSocket,
    deviceId: number,
    welcome: (state: { locked: boolean; commandId: string } | null) => void,
  ): Promise<void> {
    await this.inTurn(deviceId, async () => {
      const device = await this.devices.findDevice(deviceId);
      if (!device) return welcome(null);
      this.gateway.deviceConnected(socket, device);
      this.gateway.closeOlderConnections(socket);
      // Somebody may wait for exactly this: the app was opened just in time.
      const waiting = this.commands.get(deviceId)?.at(-1);
      const command =
        waiting?.settle && waiting.locked === device.locked ? waiting : this.remember(deviceId, device.locked);
      socket.toldLocked = device.locked;
      welcome({ locked: device.locked, commandId: command.id });
    });
  }

  /**
   * After a session change that was taken back, iPads that were told otherwise for it are told again. After an end, so
   * are those its flow did not reach.
   */
  @OnEvent(ResourceUsageLifecycleAbortedEvent.EVENT_NAME)
  @OnEvent(ResourceUsageSessionEndedEvent.EVENT_NAME)
  async syncAll(): Promise<void> {
    const connected = this.gateway.connectedIpads();
    if (connected.length === 0) return;
    const states = await this.devices.listDevices().catch((error: unknown) => {
      this.logger.error(`Could not read the state of the iPads: ${(error as Error).message}`);
      return null;
    });
    if (!states) return;
    const wanted = new Map(states.map(({ id, locked }) => [id, locked]));
    // One that is being told something right now is looked at after that.
    const toCheck = connected.filter((id) => this.turns.has(id) || wanted.get(id) !== this.gateway.toldLocked(id));
    await Promise.all(
      toCheck.map((deviceId) =>
        this.inTurn(deviceId, () => this.sync(deviceId)).catch((error: unknown) =>
          this.logger.error(`Could not tell iPad ${deviceId} its state: ${(error as Error).message}`),
        ),
      ),
    );
  }

  private async sync(deviceId: number): Promise<void> {
    const told = this.gateway.toldLocked(deviceId);
    if (told === undefined) return;
    const device = await this.devices.findDevice(deviceId);
    if (!device || device.locked === told) return;
    this.gateway.sendIpadLock(deviceId, device.locked, this.remember(deviceId, device.locked).id);
  }

  private async noteCanLock(deviceId: number, canLock: boolean): Promise<void> {
    const device = await this.devices.findDevice(deviceId);
    if (!device || device.canLock === canLock) return;
    await this.devices.setCanLock(deviceId, canLock);
    this.gateway.ipadDescribed(deviceId, canLock);
  }

  private remember(deviceId: number, locked: boolean, before?: boolean): Command {
    const command: Command = { id: randomUUID(), locked, before };
    this.commands.set(deviceId, [...(this.commands.get(deviceId) ?? []), command].slice(-REMEMBERED_COMMANDS));
    return command;
  }

  private answerTo(command: Command, withinMs: number, noAnswer: DeviceActionResult): Promise<DeviceActionResult> {
    return new Promise((resolve) => {
      const settle = (result: DeviceActionResult) => {
        clearTimeout(timer);
        command.settle = undefined;
        resolve(result);
      };
      const timer = setTimeout(() => settle(noAnswer), Math.max(0, withinMs));
      command.settle = settle;
    });
  }

  /** One after the other per iPad, so that what is stored and what the app is told stay in the same order. */
  private inTurn<T>(deviceId: number, work: () => Promise<T>): Promise<T> {
    const turn = (this.turns.get(deviceId) ?? Promise.resolve()).then(work, work);
    const settled = turn.catch(() => undefined);
    this.turns.set(deviceId, settled);
    void settled.then(() => {
      if (this.turns.get(deviceId) === settled) this.turns.delete(deviceId);
    });
    return turn;
  }
}
