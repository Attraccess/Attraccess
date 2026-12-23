import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { PluginsTable } from './PluginsTable';

const state = vi.hoisted(() => ({
  pluginDirectory: '',
  records: new Map<string, object>(),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetPlugins: () => ({
    data: [{ id: 'a', name: 'Doors', version: '1.0.0', status: 'loaded', pluginDirectory: state.pluginDirectory }],
  }),
}));
vi.mock('./useInstalledNpmPlugins', () => ({
  useInstalledNpmPlugins: () => ({ installedByDirectory: state.records }),
}));
afterEach(cleanup);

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
