import type { AttractapReader } from '@attraccess/application-models';

export class ReaderUpdatedEvent {
  public static readonly EVENT_NAME = 'reader.updated';
  constructor(public readonly reader: AttractapReader) {}
}

export class ReaderDeletedEvent {
  public static readonly EVENT_NAME = 'reader.deleted';
  constructor(public readonly readerId: number) {}
}
