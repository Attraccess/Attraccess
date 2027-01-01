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
  'filament_loaded',
  'filament_unloaded',
  'slot_changed',
  'spool_read',
  'drying_started',
  'drying_stopped',
  'filament_continued',
  'filament_cancelled',
  'extruded',
  'homed',
  'moved',
  'temperature_set',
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
  /** As the printer counts them, from 0. */
  slot: { type: 'number', integer: true, min: 0 },
  changer: { type: 'number', integer: true, min: 0 },
  material: { type: 'string', maxLength: 30 },
  color: { type: 'string', maxLength: 7 },
  answer: { type: 'string', maxLength: 10 },
  axis: { type: 'string', maxLength: 1 },
  millimetres: { type: 'number' },
  heater: { type: 'string', maxLength: 10 },
  celsius: { type: 'number', integer: true, min: 0 },
  hours: { type: 'number', integer: true, min: 1 },
  /** The printer did not answer, and may have done it all the same. */
  unconfirmed: { type: 'boolean' },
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
  slot?: number;
  changer?: number;
  material?: string;
  color?: string;
  answer?: string;
  axis?: string;
  millimetres?: number;
  heater?: string;
  celsius?: number;
  hours?: number;
  unconfirmed?: boolean;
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
