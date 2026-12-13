import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { UnsavedRepairBanner } from './UnsavedRepairBanner';

afterEach(cleanup);

it('goes back to the repair at once when nothing was changed on the canvas, and asks otherwise', async () => {
  const onBack = vi.fn();
  const user = userEvent.setup();
  const back = () => screen.getByRole('button', { name: 'Back to the repair' });
  const { rerender } = render(<UnsavedRepairBanner hasEdits={false} onBack={onBack} />);
  await user.click(back());
  expect(onBack).toHaveBeenCalledOnce();

  rerender(<UnsavedRepairBanner hasEdits onBack={onBack} />);
  await user.click(back());
  expect(onBack).toHaveBeenCalledOnce();
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Go back' }));
  expect(onBack).toHaveBeenCalledTimes(2);
});
