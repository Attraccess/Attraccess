// Reader UI example plugin: a slot widget, a button with its own screen and a confirm step, no reader-specific code.
//
// The plugin only describes data. The host validates it, transliterates it to Latin-1, checks the
// limits and renders it on every reader that can show it. Readers without a screen fall back to the
// host's no-screen policy for the confirm step and never get the button.
import {
  supportsReaderScreens,
  type PluginBackendModule,
  type PreStartContext,
  type PreStartResult,
  type ReaderSlotContribution,
  type ReaderUiActionContext,
  type ReaderUiActionResult,
  type ReaderUiContext,
  type ReaderUiNode,
  type ReaderUiProvider,
} from '@attraccess/plugins-backend-sdk';
import { Module, type DynamicModule } from '@nestjs/common';

const CONFIRM_STEP_KEY = 'tidy-up';

const TEXT = {
  en: {
    badge: 'Tidy up after use',
    title: 'Before you start',
    body: 'Is the machine clean and ready?',
    checklist: 'Cleaning checklist',
    items: ['Chips removed', 'Tools put back', 'Table wiped'],
    finish: 'Done',
    thanks: 'Thank you for tidying up.',
  },
  de: {
    badge: 'Bitte aufräumen',
    title: 'Bevor Sie starten',
    body: 'Ist die Maschine sauber und bereit?',
    checklist: 'Putzliste',
    items: ['Späne entfernt', 'Werkzeug aufgeräumt', 'Tisch abgewischt'],
    finish: 'Fertig',
    thanks: 'Danke fürs Aufräumen.',
  },
} as const;

const readerUi: ReaderUiProvider = {
  getSlotContributions(ctx: ReaderUiContext): ReaderSlotContribution[] {
    const text = TEXT[ctx.language] ?? TEXT.en;
    const contributions: ReaderSlotContribution[] = [
      {
        slotId: 'resourceList.row.status',
        key: 'tidy-hint',
        tree: { t: 'badge', text: text.badge, tone: 'primary' },
        fallback: { text: text.badge },
      },
    ];
    // Buttons need a signed-in user and a reader that can show plugin screens.
    if (ctx.userId !== undefined && supportsReaderScreens(ctx.capabilities)) {
      contributions.push({
        slotId: 'resource.details.actions',
        key: 'checklist',
        tree: { t: 'button', id: 'checklist', text: text.checklist, variant: 'secondary', chevron: true },
        fallback: { text: text.checklist },
      });
    }
    return contributions;
  },
  onAction,
};

/**
 * Every tap on the button or the screen ends up here; the answer is what the reader shows next. Back closes the screen
 * without asking the plugin.
 */
function onAction(ctx: ReaderUiActionContext): ReaderUiActionResult {
  const text = TEXT[ctx.language] ?? TEXT.en;
  if (ctx.actionId === 'finish') return { close: true, notice: { text: text.thanks, tone: 'success' } };
  return checklistScreen(text, doneItems(ctx));
}

/** The ticked items. The host keeps `state` while the screen is open; it never goes to the reader. */
function doneItems(ctx: ReaderUiActionContext): Set<number> {
  const done = new Set((ctx.screen?.state as number[] | undefined) ?? []);
  if (ctx.value !== undefined && !done.delete(ctx.value)) done.add(ctx.value);
  return done;
}

function checklistScreen(text: (typeof TEXT)[keyof typeof TEXT], done: Set<number>): ReaderUiActionResult {
  return {
    screen: {
      key: 'checklist',
      title: text.checklist,
      body: {
        t: 'col',
        c: text.items.map((item, index): ReaderUiNode => ({
          t: 'button',
          id: 'toggle',
          value: index,
          text: item,
          variant: 'secondary',
          selected: done.has(index),
        })),
      },
      actions: [{ t: 'button', id: 'finish', text: text.finish, disabled: done.size < text.items.length }],
      state: [...done],
    },
  };
}

function preStartHook(ctx: PreStartContext): PreStartResult {
  if (ctx.confirmedStepKeys.includes(CONFIRM_STEP_KEY)) return { decision: 'allow' };
  // The host passes the card user's language on readers and the user's preferred language elsewhere.
  const text = TEXT[ctx.language] ?? TEXT.en;
  return {
    decision: 'confirm',
    confirmation: {
      stepKey: CONFIRM_STEP_KEY,
      title: text.title,
      body: text.body,
      tone: 'primary',
      expiresInSec: 60,
      noScreenPolicy: 'block',
    },
  };
}

@Module({})
class ReaderUiExampleModule {}

const plugin: PluginBackendModule = {
  register: (): DynamicModule => ({ module: ReaderUiExampleModule }),
  readerUi,
  preStartHook,
};

export default plugin;
