import { describe, expect, it } from 'vitest';
import type { HistoryEntryView } from './api';
import { historyText, showsFailed } from './historyFormat';

const entry = (details: HistoryEntryView['details']) =>
  ({ action: 'matter.command_outcome', details }) as unknown as HistoryEntryView;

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

describe('historyText for renames', () => {
  const texts: Record<string, string> = {
    'devices.history.action.node_label_changed': 'Renamed from {{from}} to {{to}}',
    'devices.history.nodeLabel.named': 'Named {{name}}',
    'devices.history.nodeLabel.cleared': 'Name cleared',
    'devices.history.nodeLabel.part': '{{text}} (part {{endpointId}})',
  };
  const t = ((key: string, values: Record<string, unknown> = {}) =>
    (texts[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(values[name]))) as never;
  const exists = (() => true) as never;
  const rename = (details: HistoryEntryView['details'], endpointId: number | null = 0) =>
    ({ action: 'matter.node_label_changed', endpointId, details }) as unknown as HistoryEntryView;

  it.each([
    [{ nodeLabel: 'Kitchen' }, 0, 'Named Kitchen'],
    [{ nodeLabel: 'Kitchen', previousNodeLabel: 'Hall' }, 0, 'Renamed from Hall to Kitchen'],
    [{ nodeLabel: null, previousNodeLabel: 'Hall' }, 0, 'Name cleared'],
    [{ nodeLabel: '' }, null, 'Name cleared'],
    [{ nodeLabel: 'Lamp', previousNodeLabel: 'Relay' }, 3, 'Renamed from Relay to Lamp (part 3)'],
    [{ nodeLabel: 'Lamp' }, 3, 'Named Lamp (part 3)'],
  ])('words %j on endpoint %s', (details, endpointId, text) => {
    expect(historyText(t, exists, rename(details, endpointId))).toBe(text);
  });
});

describe('showsFailed', () => {
  const failed = (details: HistoryEntryView['details']) => showsFailed({ ...entry(details), outcome: 'failed' });

  it.each(['rejected', 'not_sent', 'contradicted'])('marks a %s command', (outcome) => {
    expect(failed({ outcome })).toBe(true);
  });

  it.each([
    { outcome: 'uncertain' },
    { outcome: 'unconfirmed' },
    { outcome: 'sidecar_lost_after_acceptance' },
    { outcome: 'uncertain', lateReport: true, matchesRequested: true },
  ])('does not call %j failed', (details) => {
    expect(failed(details)).toBe(false);
  });

  it('marks other failed entries and no successful one', () => {
    expect(showsFailed({ action: 'matter.lock_operation_failed', outcome: 'failed', details: {} } as never)).toBe(true);
    expect(showsFailed({ ...entry({ outcome: 'confirmed' }), outcome: 'succeeded' })).toBe(false);
  });
});
