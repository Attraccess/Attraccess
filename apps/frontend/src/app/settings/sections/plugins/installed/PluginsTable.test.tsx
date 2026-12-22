import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { failedQuery } from '../../../../../test-utils/failedQuery';
import { PluginsTable } from './PluginsTable';

const state = vi.hoisted(() => ({ query: undefined as object | undefined }));
vi.mock('@attraccess/react-query-client', () => ({ useGetPlugins: () => state.query }));
vi.mock('./useInstalledNpmPlugins', () => ({ useInstalledNpmPlugins: () => ({ installedByDirectory: new Map() }) }));
afterEach(cleanup);

it('shows that the plugins could not be loaded, with a retry', () => {
  const failure = failedQuery();
  state.query = failure;
  const noop = vi.fn();
  render(<PluginsTable onShowError={noop} onShowDetails={noop} onManageVersion={noop} onDelete={noop} />, {
    wrapper: MemoryRouter,
  });
  expect(screen.getByText('Could not load the entries')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(failure.refetch).toHaveBeenCalled();
});
