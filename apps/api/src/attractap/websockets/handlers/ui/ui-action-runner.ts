import {
  READER_UI_SCREEN_TIMING,
  READER_UI_SCREEN_LIMITS,
  READER_UI_TIMING,
  READER_UI_TONES,
  type ReaderUiActionContext,
  type ReaderUiActionResult,
  type ReaderUiProvider,
  type ReaderUiRefreshContext,
  type ReaderUiScreen,
  supportsReaderTabs,
  type ReaderUiTone,
} from '@attraccess/plugins-backend-sdk';
import { HookRunner, type HookCall } from '../../../../plugin-system/reader-ui/hook-runner';
import { cleanPluginText } from '../../../../resources/forms/reader-ui.validation';
import {
  needsTabs,
  validatePluginScreen,
  type ValidatedScreen,
} from '../../../../resources/forms/reader-ui-screen.validation';
import { toWireTree } from './ui-slot-builder';

export interface UiNotice {
  text: string;
  tone?: ReaderUiTone;
}

export type UiActionOutcome = { screen: ValidatedScreen } | { notice?: UiNotice };

/** A screen of a plugin, checked and in wire form; null = invalid, or more than the reader can show. */
function normalizeScreen(raw: ReaderUiScreen, tabs: boolean, reject: (reason: string) => void): ValidatedScreen | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const checked = validatePluginScreen({ ...raw, body: toWireTree(raw.body) });
  if (checked.ok && (tabs || !needsTabs(checked.value))) return checked.value;
  reject(checked.ok ? 'reader-without-tabs' : (checked as { reason: string }).reason);
  return null;
}

/** The plugin's answer, checked and in wire form; null = invalid. */
export function normalizeActionResult(raw: ReaderUiActionResult, tabs: boolean, reject: (reason: string) => void) {
  if (typeof raw !== 'object' || raw === null) return null;
  if ('screen' in raw) {
    const screen = normalizeScreen(raw.screen, tabs, reject);
    return screen && { screen };
  }
  if (raw.close !== true) return null;
  if (raw.notice === undefined) return {};
  const text = cleanPluginText(raw.notice?.text, READER_UI_SCREEN_LIMITS.maxTextChars);
  const tone = raw.notice?.tone;
  if (!text.ok || (tone !== undefined && !READER_UI_TONES.includes(tone))) return null;
  return { notice: { text: text.value, ...(tone ? { tone } : {}) } };
}

const LIMITS = {
  timeoutMs: READER_UI_SCREEN_TIMING.actionTimeoutMs,
  breakerThreshold: READER_UI_TIMING.breakerThreshold,
  breakerProbeAfterMs: READER_UI_TIMING.breakerProbeAfterMs,
};

/** Calls `onAction` of a plugin with a timeout and a circuit breaker per plugin. Never throws. */
export class UiActionRunner {
  private readonly runner = new HookRunner(LIMITS);
  /** Its own breaker: a plugin that cannot refresh its screens still answers taps. */
  private readonly refresher = new HookRunner(LIMITS);

  constructor(private readonly warn: (message: string) => void) {}

  async run(
    plugin: string,
    onAction: NonNullable<ReaderUiProvider['onAction']>,
    context: ReaderUiActionContext,
  ): Promise<HookCall<UiActionOutcome>> {
    const { result, error } = await this.runner.run<ReaderUiActionResult, UiActionOutcome>(
      plugin,
      () => onAction(context),
      (raw) => normalizeActionResult(raw, supportsReaderTabs(context.capabilities), this.rejected(plugin)),
    );
    if (result.kind === 'failure') {
      this.warn(`Action ${context.actionId} of plugin ${plugin} failed (${result.code}): ${(error as Error)?.message}`);
    }
    return result;
  }

  /** The open screen as it looks now; null: as it is. A failure changes nothing either. */
  async refresh(
    plugin: string,
    refreshScreen: NonNullable<ReaderUiProvider['refreshScreen']>,
    context: ReaderUiRefreshContext,
  ): Promise<ValidatedScreen | null> {
    const { result, error } = await this.refresher.run<ReaderUiScreen | null, { screen: ValidatedScreen | null }>(
      plugin,
      () => refreshScreen(context),
      (raw) => {
        if (raw === null) return { screen: null };
        const screen = normalizeScreen(raw, true, this.rejected(plugin));
        return screen && { screen };
      },
    );
    if (result.kind === 'ok') return result.value.screen;
    if (error)
      this.warn(`Refreshing a screen of plugin ${plugin} failed (${result.code}): ${(error as Error).message}`);
    return null;
  }

  private rejected(plugin: string) {
    return (reason: string) => this.warn(`Rejected a screen of plugin ${plugin}: ${reason}`);
  }
}
