import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { DevicePartDto } from '@attraccess/react-query-client';
import { afterEach, expect, it } from 'vitest';
import type { SeenEvent } from '../useDeviceLive';
import { EventsCard } from './EventsCard';

const text = (en: string) => ({ en, de: en });
const part = { key: 'main', events: [{ key: 'press', name: text('Pressed') }] } as unknown as DevicePartDto;
const seen = (patch: Partial<SeenEvent>): SeenEvent => ({
  part: 'main',
  event: 'press',
  data: {},
  observedAt: '2026-12-18T10:00:00Z',
  missed: false,
  ...patch,
});
afterEach(cleanup);

it('lists what the part can report and what it reported while the page is open', () => {
  render(
    <EventsCard
      part={part}
      seen={[
        seen({}),
        seen({ event: 'gone', observedAt: '2026-12-18T09:00:00Z', missed: true }),
        seen({ part: 'other' }),
      ]}
    />,
  );
  expect(screen.getByRole('heading', { level: 3, name: 'Events' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 4, name: 'Seen while this page is open' })).toBeInTheDocument();
  expect(screen.getAllByText('Pressed')).toHaveLength(2);
  expect(screen.getByText('gone')).toBeInTheDocument();
  expect(screen.getByText('(missed earlier)')).toBeInTheDocument();
});

it('says when it reports no events, and a level higher without a part heading', () => {
  render(<EventsCard part={{ ...part, events: [] }} seen={[]} level={2} />);
  expect(screen.getByRole('heading', { level: 2, name: 'Events' })).toBeInTheDocument();
  expect(screen.getByText('This part reports no events.')).toBeInTheDocument();
});
