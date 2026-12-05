import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from './api';
import { historyText } from './historyFormat';

const entry = (details: HistoryEntry['details']) =>
  ({ action: 'matter.command_outcome', details }) as unknown as HistoryEntry;

describe('historyText for commands', () => {
  const t = ((key: string, values?: { outcome?: string }) => values?.outcome ?? key) as never;
  const exists = (() => true) as never;

  it.each([
    [{ outcome: 'uncertain' }, 'devices.history.commandOutcome.uncertain'],
    [{ outcome: 'uncertain', lateReport: true, matchesRequested: true }, 'devices.history.commandOutcome.lateMatches'],
    [{ outcome: 'uncertain', lateReport: true, matchesRequested: false }, 'devices.history.commandOutcome.lateDiffers'],
  ])('words %j', (details, text) => {
    expect(historyText(t, exists, entry(details))).toBe(text);
  });
});
