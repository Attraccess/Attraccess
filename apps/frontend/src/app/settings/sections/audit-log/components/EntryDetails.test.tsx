import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { AuditEntryDto } from '@attraccess/react-query-client';
import { EntryDetails } from './EntryDetails';

afterEach(cleanup);

it.each([
  ['billing', 'Billing'],
  ['scada', 'SCADA'],
  ['some-plugin', 'some-plugin'],
])('names the license module %s as the license page does', (licenseModule, name) => {
  const entry = {
    at: '2026-12-11T10:00:00Z',
    action: 'settings.changed',
    outcome: 'succeeded',
    actorId: null,
    subjectType: 'settings',
    subjectId: null,
    operationId: 'op',
    details: { licenseModule },
  } as unknown as AuditEntryDto;
  render(<EntryDetails entry={entry} />);

  expect(screen.getByText('Module').nextElementSibling?.textContent).toBe(name);
});
