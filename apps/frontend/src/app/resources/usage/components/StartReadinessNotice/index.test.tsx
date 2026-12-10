import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { StartReadinessNotice } from '.';

afterEach(cleanup);

it('keeps the reason generic for viewers who get no details', () => {
  render(<StartReadinessNotice readiness={{ ready: false, reasons: [] }} />);

  expect(screen.getByText('Sessions cannot start right now')).toBeInTheDocument();
  expect(screen.getByText('The machine is not fully set up yet. Staff know about it.')).toBeInTheDocument();
});

it('names the meter, or the code of a refusal it has no text for', () => {
  render(
    <StartReadinessNotice
      readiness={{
        ready: false,
        reasons: [{ code: 'METER_NOT_CONFIGURED', meterId: 1, meterName: 'Energy' }, { code: 'SOMETHING_ELSE' }],
      }}
    />,
  );

  expect(screen.getByText('Energy is billed, but no flow measures it.')).toBeInTheDocument();
  expect(screen.getByText('The setup of this resource is incomplete (SOMETHING_ELSE).')).toBeInTheDocument();
});
