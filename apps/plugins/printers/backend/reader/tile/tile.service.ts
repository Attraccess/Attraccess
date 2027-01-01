// The printer tile on readers that draw: Print, Filament, Heat and Move as on the web. Readers with older firmware get
// the plain screens of `handling.ts`.
import type {
  ReaderUiActionContext,
  ReaderUiActionResult,
  ReaderUiCapabilities,
  ReaderUiRefreshContext,
  ReaderUiScreen,
} from '@attraccess/plugins-backend-sdk';
import { machineView } from '../../api/views';
import type { Clock } from '../../constants';
import type { PrinterControl } from '../../control/control.service';
import { PrinterFailure } from '../../control/failure';
import type { Operation } from '../../control/operations';
import type { PrinterConnections } from '../../printers/connections.service';
import type { PrinterRow } from '../../storage';
import { isHeat, type HeatQueue } from '../heat-queue';
import type { LateWork } from '../late-work';
import { failureLine } from '../texts';
import { pageOf, settled, type Page, type TileState } from './state';
import { tileScreen } from './tile-screen';
import { tileStep } from './tile-step';

/** `supportsReaderTabs` of the SDK; an older host does not have it, and answers no reader that could. */
export const drawsPages = (capabilities: ReaderUiCapabilities | null): boolean =>
  capabilities?.input?.touch === true && (capabilities.screens?.version ?? 0) >= 2;

/** The page a tap was made on; null on every other screen. */
export const openPage = (ctx: Pick<ReaderUiActionContext, 'screen'>): Page | null => pageOf(ctx.screen?.key ?? null);

type AnyContext = ReaderUiActionContext | ReaderUiRefreshContext;

export class PrinterTile {
  constructor(
    private readonly control: PrinterControl,
    private readonly connections: PrinterConnections,
    private readonly late: LateWork,
    private readonly heats: HeatQueue,
    private readonly clock: Clock,
  ) {}

  private async viewOf(ctx: AnyContext, printer: PrinterRow) {
    const rights = await this.control.rightsOf({ id: ctx.userId, viaReader: true }, printer);
    return machineView(printer, this.connections.snapshot(printer.id), rights, null, this.clock());
  }

  private stateOf(ctx: AnyContext): TileState {
    const page = openPage(ctx);
    return page ? settled((ctx.screen?.state ?? {}) as TileState, this.clock().getTime()) : {};
  }

  private notice(ctx: AnyContext, failure: PrinterFailure): TileState {
    return {
      notice: { text: failureLine(failure, ctx.language), at: this.clock().getTime() },
      // It did not get there: nothing to wait for.
      sentAt: undefined,
      asked: undefined,
    };
  }

  /** The open page as it looks now, else the first one. */
  async screen(
    ctx: AnyContext,
    printer: PrinterRow,
    {
      failure,
      page = openPage(ctx) ?? 'print',
      state = this.stateOf(ctx),
    }: {
      failure?: PrinterFailure;
      page?: Page;
      state?: TileState;
    } = {},
  ): Promise<ReaderUiScreen> {
    const said = failure ?? this.late.take(ctx, printer.id)?.failure;
    return tileScreen(page, {
      lang: ctx.language,
      view: await this.viewOf(ctx, printer),
      state: { ...state, ...(said ? this.notice(ctx, said) : {}) },
    });
  }

  /** Null: the tap belongs to the print itself. */
  async tap(ctx: ReaderUiActionContext, printer: PrinterRow, page: Page): Promise<ReaderUiActionResult | null> {
    const step = tileStep({
      action: ctx.actionId,
      value: ctx.value,
      page,
      state: this.stateOf(ctx),
      view: await this.viewOf(ctx, printer),
      lang: ctx.language,
      now: this.clock().getTime(),
    });
    if (!step) return null;
    const show = async (): Promise<ReaderUiActionResult> => ({ screen: await this.screen(ctx, printer, step) });
    if (!step.operations.length) return show();
    const actor = { id: ctx.userId, viaReader: true };
    const send = (operation: Operation) => this.control.operate(actor, printer, operation);
    const { operations } = step;
    const work = isHeat(operations)
      ? this.heats.run(printer.id, operations, send)
      : (async () => {
          for (const operation of operations) await send(operation);
        })();
    try {
      return await this.late.within(ctx, printer.id, work, 'done', show, show);
    } catch (error) {
      if (!(error instanceof PrinterFailure)) throw error;
      // Where it was asked for, with what was chosen there.
      return { screen: await this.screen(ctx, printer, { failure: error }) };
    }
  }
}
