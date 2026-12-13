import {
  READER_UI_SCREEN_TIMING,
  READER_UI_SCREEN_LIMITS,
  READER_UI_TIMING,
  READER_UI_TONES,
  type ReaderUiActionContext,
  type ReaderUiActionResult,
  type ReaderUiProvider,
  type ReaderUiTone,
} from '@attraccess/plugins-backend-sdk';
import { HookRunner, type HookCall } from '../../../../plugin-system/reader-ui/hook-runner';
import { cleanPluginText } from '../../../../resources/forms/reader-ui.validation';
import { validatePluginScreen, type ValidatedScreen } from '../../../../resources/forms/reader-ui-screen.validation';
import { toWireTree } from './ui-slot-builder';

export interface UiNotice {
  text: string;
  tone?: ReaderUiTone;
}

export type UiActionOutcome = { screen: ValidatedScreen } | { notice?: UiNotice };

/** The plugin's answer, checked and in wire form; null = invalid. */
export function normalizeActionResult(raw: ReaderUiActionResult, reject: (reason: string) => void) {
  if (typeof raw !== 'object' || raw === null) return null;
  if ('screen' in raw) {
    if (typeof raw.screen !== 'object' || raw.screen === null) return null;
    const checked = validatePluginScreen({ ...raw.screen, body: toWireTree(raw.screen.body) });
    if (checked.ok) return { screen: checked.value };
    reject((checked as { reason: string }).reason);
    return null;
  }
  if (raw.close !== true) return null;
  if (raw.notice === undefined) return {};
  const text = cleanPluginText(raw.notice?.text, READER_UI_SCREEN_LIMITS.maxTextChars);
  const tone = raw.notice?.tone;
  if (!text.ok || (tone !== undefined && !READER_UI_TONES.includes(tone))) return null;
  return { notice: { text: text.value, ...(tone ? { tone } : {}) } };
}

/** Calls `onAction` of a plugin with a timeout and a circuit breaker per plugin. Never throws. */
export class UiActionRunner {
  private readonly runner = new HookRunner({
    timeoutMs: READER_UI_SCREEN_TIMING.actionTimeoutMs,
    breakerThreshold: READER_UI_TIMING.breakerThreshold,
    breakerProbeAfterMs: READER_UI_TIMING.breakerProbeAfterMs,
  });

  constructor(private readonly warn: (message: string) => void) {}

  async run(
    plugin: string,
    onAction: NonNullable<ReaderUiProvider['onAction']>,
    context: ReaderUiActionContext,
  ): Promise<HookCall<UiActionOutcome>> {
    const { result, error } = await this.runner.run<ReaderUiActionResult, UiActionOutcome>(
      plugin,
      () => onAction(context),
      (raw) => normalizeActionResult(raw, (reason) => this.warn(`Rejected a screen of plugin ${plugin}: ${reason}`)),
    );
    if (result.kind === 'failure') {
      this.warn(`Action ${context.actionId} of plugin ${plugin} failed (${result.code}): ${(error as Error)?.message}`);
    }
    return result;
  }
}
