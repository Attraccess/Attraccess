import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { digitalTerminalsFor } from '../../../../backend/configuration/digital';
import { UnsupportedTerminals } from './UnsupportedTerminals';

beforeEach(() => useTranslationState.setState({ language: 'en' }));
afterEach(cleanup);

function shownTerminals(label: string) {
  return within(screen.getByRole('region', { name: label }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);
}

it.each([
  [
    '751-9301',
    [
      'AI1 (X14) · analog input',
      'AI2 (X14) · analog input',
      'AO1 (X6) · analog output',
      'AO2 (X6) · analog output',
      'PT1 (X13) · RTD temperature input',
      'PT2 (X13) · RTD temperature input',
    ],
  ],
  [
    '751-9401',
    [
      'AI1 (X14) · analog input',
      'AI2 (X14) · analog input',
      'AO1 (X6) · analog output',
      'AO2 (X6) · analog output',
      'PT1 (X13) · RTD temperature input',
      'PT2 (X13) · RTD temperature input',
      'CAN (X8) · CAN',
    ],
  ],
  [
    '751-9403',
    [
      'AO1 (X6) · analog output',
      'AO2 (X6) · analog output',
      'PT1 (X13) · RTD temperature input',
      'PT2 (X13) · RTD temperature input',
      'DALI (X14) · DALI',
    ],
  ],
])('lists the %s terminals Attraccess cannot use yet', (model, terminals) => {
  render(<UnsupportedTerminals model={model} />);
  expect(screen.getByText(/shown for reference/)).toBeTruthy();
  expect(shownTerminals('Not supported yet')).toEqual(terminals);
});

it('lists them in German', () => {
  useTranslationState.setState({ language: 'de' });
  render(<UnsupportedTerminals model="751-9403" />);
  expect(screen.getByText(/zur Orientierung angezeigt/)).toBeTruthy();
  expect(shownTerminals('Noch nicht unterstützt')).toEqual([
    'AO1 (X6) · Analogausgang',
    'AO2 (X6) · Analogausgang',
    'PT1 (X13) · RTD-Temperatureingang',
    'PT2 (X13) · RTD-Temperatureingang',
    'DALI (X14) · DALI',
  ]);
});

it('shows the 751-9301 terminals for a controller commissioned before variants were recorded', () => {
  render(<UnsupportedTerminals model={null} />);
  expect(shownTerminals('Not supported yet')).toHaveLength(6);
});

it.each(['751-9301', '751-9401', '751-9403', null])(
  'offers DO1-DO4 and DI1-DI8 as configurable terminals on %s',
  (model) => {
    expect(digitalTerminalsFor(model).map((terminal) => terminal.label)).toEqual([
      'DO1',
      'DO2',
      'DO3',
      'DO4',
      'DI1',
      'DI2',
      'DI3',
      'DI4',
      'DI5',
      'DI6',
      'DI7',
      'DI8',
    ]);
  },
);
