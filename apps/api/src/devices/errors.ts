import type { DeviceAction, DeviceText } from '@attraccess/plugins-backend-sdk';
import { BadRequestException } from '@nestjs/common';
import type { FlowFailureKind } from '../resources/flows/node-executors/node-executor.interface';

/** The device, part, state, event or action a node names no longer exists. */
export class DeviceTargetGoneError extends Error {
  constructor(
    message: string,
    /** The name of the device when only something of it is gone. */
    readonly deviceName: string | null = null,
  ) {
    super(message);
    this.name = 'DeviceTargetGoneError';
  }
}

export const GONE_TEXTS = {
  device: { en: 'The device no longer exists.', de: 'Das Gerät gibt es nicht mehr.' },
  part: { en: 'This part of the device no longer exists.', de: 'Diesen Teil des Geräts gibt es nicht mehr.' },
  state: {
    en: 'This part of the device no longer has this state.',
    de: 'Dieser Teil des Geräts hat diesen Zustand nicht mehr.',
  },
  event: {
    en: 'This part of the device no longer has this event.',
    de: 'Dieser Teil des Geräts hat dieses Ereignis nicht mehr.',
  },
  action: {
    en: 'This part of the device no longer has this action.',
    de: 'Dieser Teil des Geräts hat diese Aktion nicht mehr.',
  },
} as const satisfies Record<string, DeviceText>;

/** For run logs and results, which are in English. */
export const GONE = {
  device: GONE_TEXTS.device.en,
  part: GONE_TEXTS.part.en,
  state: GONE_TEXTS.state.en,
  event: GONE_TEXTS.event.en,
  action: GONE_TEXTS.action.en,
} as const;

export const NOT_CONFIGURED = 'The device node is not completely configured.';

/** A device node failed and still has something to say under its label: what was asked of which device, and why not. */
export class DeviceNodeFailure extends Error {
  constructor(
    message: string,
    readonly kind: FlowFailureKind,
    /** Replaces what stood under the node's label, so an earlier node's value never passes for this one's. */
    readonly payload: Record<string, unknown>,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'DeviceNodeFailure';
  }
}

/** The answer to a test of a guarded action that the person did not confirm. */
export const actionNeedsConfirmation = ({ text }: NonNullable<DeviceAction['guard']>): BadRequestException =>
  new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    code: 'DEVICE_ACTION_NEEDS_CONFIRMATION',
    message: text.en,
    text,
  });
