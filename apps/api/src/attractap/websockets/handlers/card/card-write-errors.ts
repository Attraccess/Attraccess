import type { AttractapNfcCard } from '@attraccess/application-models';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { AuthenticatedWebSocket } from '../../websocket.types';

/**
 * Error codes (HTTP exception messages) for arming a reader for a card flow: enrollment, reset,
 * web-started supervision and mass introduction. Activating a card uses CARD_OWNER_DELETED too. The frontend
 * translates them.
 */
export const CARD_WRITE_START_ERRORS = {
  READER_NOT_FOUND: 'READER_NOT_FOUND',
  READER_OFFLINE: 'READER_OFFLINE',
  READER_BUSY: 'READER_BUSY',
  READER_NOT_LINKED_TO_RESOURCE: 'READER_NOT_LINKED_TO_RESOURCE',
  READER_MASS_INTRODUCTION_NOT_SUPPORTED: 'READER_MASS_INTRODUCTION_NOT_SUPPORTED',
  READER_SUPERVISION_NOT_SUPPORTED: 'READER_SUPERVISION_NOT_SUPPORTED',
  READER_SESSION_IN_PROGRESS: 'READER_SESSION_IN_PROGRESS',
  READER_DID_NOT_RESPOND: 'READER_DID_NOT_RESPOND',
  READER_FIRMWARE_UPDATE_REQUIRED: 'READER_FIRMWARE_UPDATE_REQUIRED',
  READER_NOT_ALLOWED_TO_WRITE_CARDS: 'READER_NOT_ALLOWED_TO_WRITE_CARDS',
  READER_CARD_ENROLLMENT_NOT_SUPPORTED: 'READER_CARD_ENROLLMENT_NOT_SUPPORTED',
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  CARD_NOT_FOUND: 'CARD_NOT_FOUND',
  /** A UID-only card has nothing to reset on the card: it is deleted without a reader. */
  CARD_IS_UID_ONLY: 'CARD_IS_UID_ONLY',
  /** The card of a deleted user can be neither reset nor activated. */
  CARD_OWNER_DELETED: 'CARD_OWNER_DELETED',
} as const;

/** A card a reader can be armed to reset: it exists, holds a key and still has its owner. */
export function assertCardResettable(card: AttractapNfcCard | undefined): void {
  if (!card) {
    throw new NotFoundException(CARD_WRITE_START_ERRORS.CARD_NOT_FOUND);
  }
  if (card.type === 'uid-only') {
    throw new BadRequestException(CARD_WRITE_START_ERRORS.CARD_IS_UID_ONLY);
  }
  if (!card.user) {
    throw new BadRequestException(CARD_WRITE_START_ERRORS.CARD_OWNER_DELETED);
  }
}

/**
 * Readers on firmware before 2.0.0 cannot relay card commands, so the server cannot check or write
 * a card through them. Every connection of the reader must relay: any of them may receive the card.
 * A BLE Bridge has no NFC at all, which no update changes.
 */
export function assertReaderRelaysCards(sockets: readonly AuthenticatedWebSocket[]): void {
  if (sockets.some((socket) => socket.state.nfc === false)) {
    throw new BadRequestException(CARD_WRITE_START_ERRORS.READER_CARD_ENROLLMENT_NOT_SUPPORTED);
  }
  if (sockets.some((socket) => !socket.state.cardRelay)) {
    throw new BadRequestException(CARD_WRITE_START_ERRORS.READER_FIRMWARE_UPDATE_REQUIRED);
  }
}
