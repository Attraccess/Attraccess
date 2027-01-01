// The host calls the reader provider as a plain object; the Nest module publishes its service here when it is up.
import type {
  ReaderSlotContribution,
  ReaderUiActionContext,
  ReaderUiActionResult,
  ReaderUiContext,
  ReaderUiProvider,
  ReaderUiRefreshContext,
  ReaderUiScreen,
} from '@attraccess/plugins-backend-sdk';

export interface ReaderServices {
  slots(ctx: ReaderUiContext): Promise<ReaderSlotContribution[]>;
  action(ctx: ReaderUiActionContext): Promise<ReaderUiActionResult>;
  refresh(ctx: ReaderUiRefreshContext): Promise<ReaderUiScreen | null>;
}

let current: ReaderServices | null = null;

export function publishReaderServices(services: ReaderServices | null): void {
  current = services;
}

export const readerUiProvider: ReaderUiProvider = {
  getSlotContributions: async (ctx) => (current ? current.slots(ctx) : []),
  onAction: async (ctx) => (current ? current.action(ctx) : { close: true }),
  refreshScreen: async (ctx) => (current ? current.refresh(ctx) : null),
};
