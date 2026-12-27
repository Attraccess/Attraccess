import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { DeviceHealthDto } from '@attraccess/react-query-client';
import { DeviceHealthChip } from './DeviceHealthChip';

afterEach(cleanup);

const health = (reason: string | null) => ({ state: 'sleeping', since: null, reason }) as DeviceHealthDto;

it('calls an iPad whose app is closed "app not open", not asleep, and says that this is normal', () => {
  render(<DeviceHealthChip health={health('ipad_app_closed')} missing={null} />);
  expect(screen.getByText('App not open')).toBeInTheDocument();
  expect(screen.getByText(/The app is not open. This is normal/)).toBeInTheDocument();
  cleanup();
  render(<DeviceHealthChip health={health(null)} missing={null} />);
  expect(screen.getByText('Asleep')).toBeInTheDocument();
});
