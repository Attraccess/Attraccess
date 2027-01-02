// Who may do what with the printer of a machine. The one place with these rules: web, reader and tests use it.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginAccessPrincipal, PluginContext } from '@attraccess/plugins-backend-sdk';
import { PLUGIN_CONTEXT } from '../constants';
import { MANAGE_PRINTERS } from '../permissions';
import type { PrinterRow, PrintRow } from '../storage';

export interface PrinterRights {
  manager: boolean;
  hasSession: boolean;
  /** Pause, resume, light, filament, movement and temperatures. */
  control: boolean;
  cancel: boolean;
  /** Keep files for this printer. */
  upload: boolean;
  start: boolean;
  camera: boolean;
  /** The file name of the running print. */
  details: boolean;
  /** The person could start a session on this machine: introduced, with a supervisor, or otherwise allowed. */
  mayStartSession: boolean;
  /** Whether a session gives members anything on this printer. */
  sessionHelps: boolean;
  /** Whether the person could start prints once they have a session. */
  mayPrint: boolean;
}

@Injectable()
export class PrinterAccess {
  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  async isManager(principal: PluginAccessPrincipal, resourceId: number | null): Promise<boolean> {
    const access = this.context.resourceAccess;
    if (await access.hasPermission(principal, MANAGE_PRINTERS)) return true;
    return resourceId !== null && access.canMaintain(principal, resourceId);
  }

  /**
   * What the person may do now. `openPrint` is the running print: on a shared machine only its owner (or a manager)
   * controls it.
   */
  async rights(
    principal: PluginAccessPrincipal,
    printer: PrinterRow,
    openPrint: Pick<PrintRow, 'userId'> | null = null,
  ): Promise<PrinterRights> {
    const userId = typeof principal === 'number' ? principal : principal.id;
    const resourceId = printer.resourceId;
    const access = this.context.resourceAccess;
    const manager = await this.isManager(principal, resourceId);
    const sessions = resourceId === null ? [] : await access.getActiveSessions(resourceId);
    const hasSession = sessions.some((session) => session.userId === userId);
    const owns = !openPrint?.userId || openPrint.userId === userId || sessions.length <= 1;
    const member = hasSession && owns;
    const attribution =
      manager || (resourceId !== null && (await access.canSeeUsageAttribution(principal, resourceId)));
    const session = resourceId === null || hasSession ? null : await access.canStart(principal, resourceId);
    const mayStartSession = hasSession || !!session?.allowed || !!session?.requiresSupervision;
    const mayUseMachine = mayStartSession || (manager && resourceId !== null);
    const mayPrint = manager || printer.membersUpload;
    return {
      manager,
      hasSession,
      control: manager || (member && printer.membersControl),
      cancel: manager || (member && printer.membersControl),
      upload: manager || (printer.membersUpload && mayUseMachine),
      // Nobody starts without their own session, so no print lands on a machine somebody else is using.
      start: hasSession && mayPrint,
      camera: manager || (hasSession && printer.membersCamera),
      // Everybody may know the name of the file they print themselves.
      details: manager || (hasSession && (attribution || openPrint?.userId === userId)),
      mayStartSession,
      sessionHelps: printer.membersControl || printer.membersUpload || printer.membersCamera,
      mayPrint,
    };
  }
}
