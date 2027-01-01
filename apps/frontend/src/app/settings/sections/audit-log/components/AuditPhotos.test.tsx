// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import type { AuditEntryDto } from '@attraccess/react-query-client';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuditEntrySigns } from './AuditEntrySigns';
import { EntryDetails } from './EntryDetails';

const wrongPin: AuditEntryDto = {
  id: 9,
  at: '2026-12-27T12:00:00.000Z',
  domain: 'administration',
  pluginId: 'core',
  action: 'device.pin_entered',
  operationId: 'op 1',
  actorId: null,
  authenticationMethod: null,
  apiTokenId: null,
  outcome: 'failed',
  subjectType: 'device',
  subjectId: 7,
  subjectLabel: 'Saw iPad',
  details: { provider: 'companion', wrongTries: 2, happenedAt: '2026-12-27T11:59:59.000Z' },
  photos: [
    { camera: 'front', state: 'stored', reason: null },
    { camera: 'back', state: 'missing', reason: 'in_use' },
  ],
};
const load = vi.fn();

beforeEach(() => {
  load.mockReset().mockResolvedValue({ ok: true, blob: async () => new Blob(['photo']) });
  vi.stubGlobal('fetch', load);
  URL.createObjectURL = vi.fn(() => 'blob:photo');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows the photo of one camera, larger on request, and why the other has none', async () => {
  render(<EntryDetails entry={wrongPin} />);
  const photo = await screen.findByRole('img', { name: 'Photo after a wrong PIN: Front camera' });
  expect(photo).toHaveAttribute('src', 'blob:photo');
  expect(load).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/\/api\/admin\/audit-log\/photos\/op%201\/front$/),
    { credentials: 'include' },
  );
  expect(screen.getByText('Back camera')).toBeInTheDocument();
  expect(screen.getByText('No photo: the camera was in use.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Enlarge: Front camera' }));
  expect(await within(screen.getByRole('dialog')).findByRole('img')).toHaveAttribute('src', 'blob:photo');
});

it('says that a photo is on its way or cannot be loaded', async () => {
  load.mockResolvedValue({ ok: false, status: 404 });
  const photos: AuditEntryDto['photos'] = [
    { camera: 'front', state: 'waiting', reason: null },
    { camera: 'back', state: 'stored', reason: null },
  ];
  render(<EntryDetails entry={{ ...wrongPin, photos }} />);
  expect(screen.getByText(/This photo has not arrived yet/)).toBeInTheDocument();
  expect(await screen.findByText('The photo could not be loaded.')).toBeInTheDocument();
});

it('names the fields of a device and shows both times of an entry that arrived late', () => {
  const { rerender } = render(<EntryDetails entry={{ ...wrongPin, photos: undefined }} />);
  expect(screen.queryByText('Photos')).not.toBeInTheDocument();
  expect(screen.getByText('System or anonymous')).toBeInTheDocument();
  expect(screen.getByText('Device type').nextElementSibling).toHaveTextContent('Companion');
  expect(screen.getByText('Wrong PINs in a row').nextElementSibling).toHaveTextContent('2');
  expect(screen.queryByText('Happened')).not.toBeInTheDocument();
  rerender(
    <EntryDetails entry={{ ...wrongPin, photos: undefined, details: { happenedAt: '2026-12-26T08:00:00.000Z' } }} />,
  );
  expect(screen.getByText('Happened').nextElementSibling).toHaveTextContent('26');
  expect(screen.getByText('Received').nextElementSibling).toHaveTextContent('27');
});

it('marks entries with photos and late ones in the list', () => {
  const { rerender } = render(<AuditEntrySigns entry={wrongPin} />);
  expect(screen.getByText('With photos')).toBeInTheDocument();
  expect(screen.queryByText(/arrived later/)).not.toBeInTheDocument();
  const [, missing] = wrongPin.photos ?? [];
  rerender(
    <AuditEntrySigns entry={{ ...wrongPin, photos: [missing], details: { happenedAt: '2026-12-26T08:00:00.000Z' } }} />,
  );
  expect(screen.queryByText('With photos')).not.toBeInTheDocument();
  expect(screen.getByText(/^Happened .*, arrived later$/)).toBeInTheDocument();
});
