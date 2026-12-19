import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OnboardCard } from './Cards';

const configuration = {
  snapshot: { version: 1 as const, physicalPoints: [], logicalChannels: [] },
  metadata: { names: {}, presets: [] },
};
const live = { applied: null, busy: false, enabled: false, command: vi.fn() };

function renderCard(model: string | null) {
  render(
    <OnboardCard
      configuration={configuration}
      live={live}
      disabled={false}
      editTerminal={vi.fn()}
      editBus={vi.fn()}
      model={model}
    />,
  );
}

beforeEach(() => useTranslationState.setState({ language: 'en' }));
afterEach(cleanup);

it('names the 751-9402 outputs DIO1-DIO4 and warns about the X5 field supply', () => {
  renderCard('751-9402');
  const outputs = within(screen.getByRole('region', { name: 'Outputs' }));
  for (const label of ['DIO1', 'DIO2', 'DIO3', 'DIO4']) expect(outputs.getByText(label)).toBeTruthy();
  expect(outputs.queryByText('DO1')).toBeNull();
  expect(outputs.getByText(/24 V field supply on X5 Uin\+ \(pin 1\) and 0 V \(pin 2\)/)).toBeTruthy();
});

it('names the 751-9402 outputs and warns about the field supply in German', () => {
  useTranslationState.setState({ language: 'de' });
  renderCard('751-9402');
  const outputs = within(screen.getByRole('region', { name: 'Ausgänge' }));
  for (const label of ['DIO1', 'DIO2', 'DIO3', 'DIO4']) expect(outputs.getByText(label)).toBeTruthy();
  expect(outputs.queryByText('DO1')).toBeNull();
  expect(outputs.getByText(/0 V \(Pin 2\)\. Schließen Sie diese Versorgung an/)).toBeTruthy();
});

it.each(['751-9403', '751-9301'])('shows DO1-DO4 without the field-supply warning on the %s', (model) => {
  renderCard(model);
  const outputs = within(screen.getByRole('region', { name: 'Outputs' }));
  for (const label of ['DO1', 'DO2', 'DO3', 'DO4']) expect(outputs.getByText(label)).toBeTruthy();
  expect(screen.queryByText(/field supply/)).toBeNull();
});
