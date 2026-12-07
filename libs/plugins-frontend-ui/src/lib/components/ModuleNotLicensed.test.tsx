// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ModuleNotLicensed } from './ModuleNotLicensed';

afterEach(cleanup);

describe('ModuleNotLicensed', () => {
  it('shows the title, the description and a link to the license settings', () => {
    render(
      <ModuleNotLicensed
        title="Not included in your license"
        description="The license does not include Attractap."
        settingsLink={{ label: 'Open license settings', href: '/settings/general' }}
        data-cy="readers-not-licensed"
      />,
    );
    expect(screen.getByText('Not included in your license')).toBeInTheDocument();
    expect(screen.getByText('The license does not include Attractap.')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Open license settings' });
    expect(link).toHaveAttribute('href', '/settings/general');
    expect(link).toHaveAttribute('data-cy', 'readers-not-licensed-settings-link');
    expect(document.querySelector('[data-cy="readers-not-licensed"]')).not.toBeNull();
  });

  it('renders no link without one', () => {
    render(<ModuleNotLicensed title="Not included" description="Ask an administrator." />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(document.querySelector('[data-cy="module-not-licensed"]')).not.toBeNull();
  });
});
