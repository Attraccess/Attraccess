// What the audit log records about printers. Never a secret, address or file content.
import { Inject, Injectable } from '@nestjs/common';
import type {
  AuthenticationMethod,
  PluginAuditDomainDeclaration,
  PluginContext,
} from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { PLUGIN_CONTEXT } from './constants';

const ACTIONS = [
  'added',
  'changed',
  'deleted',
  'assigned',
  'unassigned',
  'uploaded',
  'file_deleted',
  'started',
  'paused',
  'resumed',
  'cancelled',
  'light',
  'slicing_changed',
] as const;
/** What concerns the slicer as a whole, not one printer. */
const SLICER_ACTIONS = ['slicer_changed', 'slicer_profile_imported', 'slicer_profile_removed'] as const;
export type SlicerAuditAction = (typeof SLICER_ACTIONS)[number];
export type PrinterAuditAction = (typeof ACTIONS)[number];

const details = {
  printerName: { type: 'string', maxLength: 255 },
  resourceId: { type: 'number', integer: true, min: 1 },
  fileName: { type: 'string', maxLength: 500 },
  on: { type: 'boolean' },
  profileName: { type: 'string', maxLength: 255 },
  viaReader: { type: 'boolean' },
} as const;

export const PRINTERS_AUDIT_DOMAIN: PluginAuditDomainDeclaration = {
  domain: 'printers',
  labels: { en: '3D Printers', de: '3D-Drucker' },
  actions: [
    ...ACTIONS.map((action) => ({ action: `printers.${action}`, subjectTypes: ['printers.printer'], details })),
    ...SLICER_ACTIONS.map((action) => ({ action: `printers.${action}`, subjectTypes: ['printers.slicer'], details })),
  ],
};

/** Who did it; a reader's card user has `viaReader`. */
export interface PrinterActor {
  id: number;
  authenticationMethod?: AuthenticationMethod;
  apiTokenId?: number;
  viaReader?: boolean;
  /** Of a request: an API token's scope. */
  effectivePermissions?: Set<string>;
}

export interface AuditDetails {
  printerName?: string;
  resourceId?: number;
  fileName?: string;
  on?: boolean;
  profileName?: string;
}

@Injectable()
export class PrinterAudit {
  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  /** Best effort: a failing audit log never fails what the person did. */
  async record(
    action: PrinterAuditAction,
    actor: PrinterActor,
    printerId: number,
    detail: AuditDetails = {},
  ): Promise<void> {
    await this.write(action, actor, { type: 'printers.printer', id: printerId }, detail);
  }

  async recordSlicer(action: SlicerAuditAction, actor: PrinterActor, detail: AuditDetails = {}): Promise<void> {
    await this.write(action, actor, { type: 'printers.slicer', id: 1 }, detail);
  }

  private async write(
    action: PrinterAuditAction | SlicerAuditAction,
    actor: PrinterActor,
    subject: { type: string; id: number },
    detail: AuditDetails,
  ): Promise<void> {
    try {
      await this.context.audit?.record({
        action: `printers.${action}`,
        operationId: randomUUID(),
        principal: {
          userId: actor.id,
          authenticationMethod: actor.authenticationMethod ?? 'session',
          ...(actor.apiTokenId === undefined ? {} : { apiTokenId: actor.apiTokenId }),
        },
        outcome: 'succeeded',
        subject,
        // The audit service drops a whole event that carries a key without a value (no machine, no file name).
        details: {
          ...Object.fromEntries(Object.entries(detail).filter(([, value]) => value !== undefined)),
          ...(actor.viaReader ? { viaReader: true } : {}),
        },
      });
    } catch (error) {
      this.context.logger.warn?.(`Audit entry ${action} failed: ${error instanceof Error ? error.message : error}`);
    }
  }
}
