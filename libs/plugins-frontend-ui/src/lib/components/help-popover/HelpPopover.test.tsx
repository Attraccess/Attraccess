// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { HelpPopover } from './HelpPopover';

describe('HelpPopover', () => {
  const renderHelp = () =>
    render(
      <HelpPopover label="What is a fabric?" title="Fabric" data-cy="help">
        The secure network of all your Matter devices.
      </HelpPopover>,
    );

  it('is a button named by its question, with the detail hidden until opened', () => {
    renderHelp();
    expect(screen.getByRole('button', { name: 'What is a fabric?' })).toBeInTheDocument();
    expect(screen.queryByText('The secure network of all your Matter devices.')).not.toBeInTheDocument();
  });

  it('opens on a press', async () => {
    const user = userEvent.setup();
    renderHelp();
    await user.click(screen.getByRole('button', { name: 'What is a fabric?' }));
    expect(await screen.findByText('The secure network of all your Matter devices.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent('Fabric');
  });

  it.each(['{Enter}', ' '])('opens from the keyboard with %s', async (key) => {
    const user = userEvent.setup();
    renderHelp();
    await user.tab();
    expect(screen.getByRole('button', { name: 'What is a fabric?' })).toHaveFocus();
    await user.keyboard(key);
    expect(await screen.findByText('The secure network of all your Matter devices.')).toBeInTheDocument();
  });

  it('names the popover by the question when it has no title', async () => {
    const user = userEvent.setup();
    render(<HelpPopover label="What is a sidecar?">Detail.</HelpPopover>);
    await user.click(screen.getByRole('button', { name: 'What is a sidecar?' }));
    expect(await screen.findByRole('dialog', { name: 'What is a sidecar?' })).toBeInTheDocument();
  });
});
