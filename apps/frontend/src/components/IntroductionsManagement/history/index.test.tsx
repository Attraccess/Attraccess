import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { IntroductionHistoryModal } from '.';

afterEach(cleanup);

it('shows the load error instead of an empty history', () => {
  render(
    <IntroductionHistoryModal isOpen onClose={vi.fn()} history={[]} isLoading={false} error={{ onRetry: vi.fn() }} />,
  );
  expect(screen.getByText('Could not load the entries')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
});
