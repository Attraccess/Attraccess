import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { PluginsTable } from './PluginsTable';

const state = vi.hoisted(() => ({
  pluginDirectory: '',
  records: new Map<string, object>(),
  overrides: {} as object,
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetPlugins: () => ({
    data: [
      {
        id: 'a',
        name: 'Doors',
        version: '1.0.0',
        status: 'loaded',
        pluginDirectory: state.pluginDirectory,
        ...state.overrides,
      },
    ],
  }),
}));
vi.mock('./useInstalledNpmPlugins', () => ({
  useInstalledNpmPlugins: () => ({ installedByDirectory: state.records }),
}));
afterEach(() => {
  cleanup();
  state.overrides = {};
});

it.each([
  ['a ZIP plugin', 'doors', new Map(), 'Installed from file'],
  ['a registry directory without a record', 'npm-ZG9vcnM', new Map(), null],
  ['an official package', 'npm-ZG9vcnM', new Map([['npm-ZG9vcnM', { classification: 'official' }]]), 'Official'],
  ['a community package', 'npm-ZG9vcnM', new Map([['npm-ZG9vcnM', { classification: 'community' }]]), 'Community'],
])('labels %s', (_case, pluginDirectory, records, label) => {
  Object.assign(state, { pluginDirectory, records });
  const noop = vi.fn();
  render(<PluginsTable onShowError={noop} onShowDetails={noop} onManageVersion={noop} onDelete={noop} />, {
    wrapper: MemoryRouter,
  });
  expect(screen.getByText('Doors')).toBeTruthy();
  for (const text of ['Installed from file', 'Official', 'Community'])
    expect(screen.queryAllByText(text)).toHaveLength(text === label ? 1 : 0);
});

it('lists a plugin without a readable plugin.json as refused, without a version, and lets it be removed', () => {
  Object.assign(state, {
    pluginDirectory: 'doors',
    records: new Map(),
    overrides: { name: 'doors', version: '', status: 'error', refused: true, error: 'The plugin.json is damaged' },
  });
  const onShowError = vi.fn();
  const noop = vi.fn();
  render(<PluginsTable onShowError={onShowError} onShowDetails={noop} onManageVersion={noop} onDelete={noop} />, {
    wrapper: MemoryRouter,
  });
  expect(document.querySelector('.chip:empty')).toBeNull();
  (document.querySelector('[data-cy="plugins-list-status-a"]') as HTMLElement).click();
  expect(onShowError).toHaveBeenCalledWith({
    id: 'a',
    name: 'doors',
    error: 'The plugin.json is damaged',
    refused: true,
  });
  expect(document.querySelector('[data-cy="plugins-list-actions-button-a"]')).not.toBeNull();
});
