import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MarketplacePluginDto } from '@attraccess/react-query-client';
import { afterEach, expect, it, vi } from 'vitest';
import { InstallPlan } from './InstallPlan';

afterEach(cleanup);

const plugin = {
  name: '@attraccess/plugin-demo',
  version: '1.0.0',
  classification: 'community',
  permissions: [],
  dependencies: [],
  registry: { url: 'https://registry.example' },
} as unknown as MarketplacePluginDto;

function mount(approved: boolean, onApprovedChange = vi.fn()) {
  const view = render(
    <InstallPlan
      plugin={plugin}
      planRoot={undefined}
      hasDependencies={false}
      dependencyPlan={undefined}
      planError={undefined}
      isResolvingDependencies={false}
      approved={approved}
      onApprovedChange={onApprovedChange}
      failure={null}
    />,
  );
  return { ...view, onApprovedChange };
}

it('asks for the install approval with the HeroUI checkbox (ATT-1424)', async () => {
  const user = userEvent.setup();
  const { container, onApprovedChange } = mount(false);

  const checkbox = screen.getByRole('checkbox', { name: 'I acknowledge this source and its requested permissions.' });
  expect(checkbox).not.toBeChecked();
  expect(container.querySelector('[data-cy="marketplace-install-approval"]')).toBeInTheDocument();
  // The only native checkbox is the one inside HeroUI's Checkbox, never a bare one.
  for (const input of container.querySelectorAll('input[type="checkbox"]')) {
    expect(input.closest('[data-cy="marketplace-install-approval"]')).not.toBeNull();
  }

  await user.click(checkbox);
  expect(onApprovedChange).toHaveBeenCalledWith(true);
});

it('reflects an approval that was already given', () => {
  mount(true);
  expect(screen.getByRole('checkbox')).toBeChecked();
});
