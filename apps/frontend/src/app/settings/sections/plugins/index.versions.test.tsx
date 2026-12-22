import '@testing-library/jest-dom/vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
// Register the shared API mocks before loading the component's feature modules.
import { chooseRowAction, hoisted, makePlugin, renderWithQuery } from './index.test.hoisted';
import { PluginsSection } from './index';

describe('PluginsSection update checks and version replacement', () => {
  it('checks marketplace plugins for updates and takes the admin to the in-place update flow', async () => {
    hoisted.plugins = [makePlugin()];
    const installed = {
      name: 'Cool Plugin',
      version: '1.2.3',
      registryId: 'npm',
      registryUrl: 'https://registry.npmjs.org',
      classification: 'community',
      classificationReason: 'Marketplace package',
      requestedSpec: 'latest',
      updateOverride: 'inherit',
    };
    const checked = {
      ...installed,
      updateCheck: {
        checkedAt: '2026-09-21T12:00:00.000Z',
        candidate: '1.2.4',
        state: 'available',
        error: null,
      },
    };
    hoisted.apiMock.mockImplementation((url: string) => {
      if (url.endsWith('/api/plugins/installed')) return Promise.resolve({ ok: true, json: async () => [installed] });
      if (url.endsWith('/api/plugins/registries')) return Promise.resolve({ ok: true, json: async () => [] });
      if (url.endsWith('/api/plugins/installed/Cool%20Plugin/versions'))
        return Promise.resolve({
          ok: true,
          json: async () => [
            { version: '1.2.3', direction: 'current', compatible: true },
            { version: '1.2.4', direction: 'newer', compatible: true },
          ],
        });
      return Promise.resolve({ ok: true, json: async () => ({ results: [], errors: [] }) });
    });
    hoisted.checkAllInstalledPackagesMock.mockResolvedValue([checked]);
    const user = userEvent.setup();
    renderWithQuery(<PluginsSection />);

    await user.click(await screen.findByRole('button', { name: 'Check all now' }));
    expect(await screen.findByText('Plugin updates are available')).toBeInTheDocument();
    expect(
      screen.getByText(
        'One installed marketplace plugin has an update. Automatic updates are off, so nothing is installed on its own. Review the updates to install them.',
      ),
    ).toBeInTheDocument();
    expect(hoisted.checkAllInstalledPackagesMock).toHaveBeenCalledOnce();

    await user.click(screen.getByRole('button', { name: 'Review updates' }));
    expect(await screen.findByRole('heading', { name: 'Manage Cool Plugin version' })).toBeInTheDocument();
    expect(await screen.findByRole('radio', { name: /^1\.2\.4 / })).toBeInTheDocument();
  });

  it('shows why the server refused a version replacement and keeps the dialog open', async () => {
    hoisted.plugins = [makePlugin()];
    const installed = {
      name: 'Cool Plugin',
      version: '1.2.3',
      registryId: 'npm',
      registryUrl: 'https://registry.npmjs.org',
      classification: 'community',
      classificationReason: 'Marketplace package',
      requestedSpec: 'latest',
      updateOverride: 'inherit',
    };
    hoisted.apiMock.mockImplementation((url: string) => {
      if (url.endsWith('/api/plugins/installed')) return Promise.resolve({ ok: true, json: async () => [installed] });
      if (url.endsWith('/api/plugins/registries')) return Promise.resolve({ ok: true, json: async () => [] });
      if (url.endsWith('/api/plugins/installed/Cool%20Plugin/versions'))
        return Promise.resolve({
          ok: true,
          json: async () => [
            {
              version: '1.2.3',
              direction: 'current',
              compatible: true,
              permissionAdditions: [],
              permissionRemovals: [],
            },
            { version: '1.2.4', direction: 'newer', compatible: true, permissionAdditions: [], permissionRemovals: [] },
          ],
        });
      return Promise.resolve({ ok: true, json: async () => ({ results: [], errors: [] }) });
    });
    hoisted.checkAllInstalledPackagesMock.mockResolvedValue([
      {
        ...installed,
        updateCheck: { checkedAt: '2026-09-21T12:00:00.000Z', candidate: '1.2.4', state: 'available', error: null },
      },
    ]);
    hoisted.replaceInstalledPackageMock.mockRejectedValue({
      status: 400,
      body: { message: 'Replacement blocked: storage declaration is invalid' },
    });
    const user = userEvent.setup();
    renderWithQuery(<PluginsSection />);

    await user.click(await screen.findByRole('button', { name: 'Check all now' }));
    await user.click(await screen.findByRole('button', { name: 'Review updates' }));
    await user.click(await screen.findByRole('radio', { name: /^1\.2\.4 / }));
    await user.click(screen.getByRole('button', { name: 'Update to 1.2.4' }));

    await waitFor(() =>
      expect(hoisted.errorToast).toHaveBeenCalledWith({
        title: 'Could not replace the plugin',
        description: 'Replacement blocked: storage declaration is invalid',
      }),
    );
    expect(screen.getByRole('radio', { name: /^1\.2\.4 / })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Update to 1.2.4' })).toBeEnabled();
  });

  it('reports failed package update checks', async () => {
    hoisted.plugins = [makePlugin()];
    const installed = {
      name: 'Cool Plugin',
      version: '1.2.3',
      registryId: 'npm',
      registryUrl: 'https://registry.npmjs.org',
      classification: 'community',
      classificationReason: 'Marketplace package',
      requestedSpec: 'latest',
      updateOverride: 'inherit',
    };
    hoisted.apiMock.mockImplementation((url: string) => {
      if (url.endsWith('/api/plugins/installed')) return Promise.resolve({ ok: true, json: async () => [installed] });
      if (url.endsWith('/api/plugins/registries')) return Promise.resolve({ ok: true, json: async () => [] });
      return Promise.resolve({ ok: true, json: async () => ({ results: [], errors: [] }) });
    });
    hoisted.checkAllInstalledPackagesMock.mockResolvedValue([
      {
        ...installed,
        updateCheck: {
          checkedAt: '2026-09-22T12:00:00.000Z',
          candidate: null,
          state: 'failed',
          error: 'Registry unavailable',
        },
      },
    ]);
    const user = userEvent.setup();
    renderWithQuery(<PluginsSection />);

    await user.click(await screen.findByRole('button', { name: 'Check all now' }));

    await waitFor(() => expect(hoisted.errorToast).toHaveBeenCalledWith({ title: 'Could not check plugin updates' }));
    expect(hoisted.successToast).not.toHaveBeenCalled();
  });

  it('shows the installed version when an update waits for the restart, not the one still running', async () => {
    hoisted.plugins = [makePlugin({ version: '1.2.3' })];
    const installed = {
      name: 'Cool Plugin',
      version: '1.2.4',
      installPath: '/plugins/cool',
      registryId: 'npm',
      registryUrl: 'https://registry.npmjs.org',
      classification: 'community',
      classificationReason: 'Marketplace package',
      requestedSpec: null,
      updateOverride: 'inherit',
    };
    hoisted.apiMock.mockImplementation((url: string) => {
      if (url.endsWith('/api/plugins/installed')) return Promise.resolve({ ok: true, json: async () => [installed] });
      if (url.endsWith('/api/plugins/registries')) return Promise.resolve({ ok: true, json: async () => [] });
      if (url.endsWith('/api/plugins/installed/Cool%20Plugin/versions'))
        return Promise.resolve({
          ok: true,
          json: async () => [
            {
              version: '1.2.4',
              direction: 'current',
              compatible: true,
              permissionAdditions: [],
              permissionRemovals: [],
            },
          ],
        });
      return Promise.resolve({ ok: true, json: async () => ({ results: [], errors: [] }) });
    });
    const user = userEvent.setup();
    renderWithQuery(<PluginsSection />);

    await chooseRowAction(user, 'plugin-1', 'Manage version');

    const current = await screen.findByRole('heading', { name: 'Current version' });
    expect(current.closest('section')).toHaveTextContent('1.2.4');
    expect(current.closest('section')).not.toHaveTextContent('1.2.3');
    expect(await screen.findByRole('textbox', { name: 'Requested version or channel' })).toHaveValue('1.2.4');
  });
});

// A constructed state: npm installs write the package name into plugin.json, so both names are normally equal.
describe('PluginsSection row actions when the plugin name differs from the npm package name', () => {
  const PACKAGE = '@attraccess/plugin-matter';
  const ENCODED = encodeURIComponent(PACKAGE);
  const installed = {
    name: PACKAGE,
    version: '1.2.4',
    installPath: 'npm-matter',
    registryId: 'private',
    registryUrl: 'https://packages.example.test',
    classification: 'official',
    classificationReason: 'Marketplace package',
    requestedSpec: '~1.2.0',
    updateOverride: 'patch',
  };
  const details = {
    name: PACKAGE,
    version: '1.2.4',
    displayName: 'Matter package details',
    permissions: [],
    registry: { id: 'private', name: 'Private', url: 'https://packages.example.test' },
    classification: 'official',
    installable: true,
  };

  function installMatter() {
    hoisted.plugins = [makePlugin({ name: 'matter', pluginDirectory: 'npm-matter', status: 'loaded' })];
    hoisted.apiMock.mockImplementation((url: string) => {
      const data = url.endsWith('/api/plugins/installed')
        ? [installed]
        : url.endsWith(`/installed/${ENCODED}/versions`)
          ? [
              {
                version: '1.3.0',
                direction: 'newer',
                compatible: true,
                permissionAdditions: [],
                permissionRemovals: [],
                semverImpact: 'minor',
                dependencies: [{ name: '@attraccess/plugin-core', version: '^1', required: true }],
              },
            ]
          : url.includes(`/marketplace/${ENCODED}?`)
            ? details
            : [];
      return Promise.resolve({ ok: true, json: async () => data });
    });
    hoisted.dependencyPlan = { root: PACKAGE, token: 'matter-plan', plugins: [] };
    hoisted.updateInstalledPackagePolicyMock.mockResolvedValue(installed);
  }

  it('shows and saves the update settings of the installed npm package', async () => {
    installMatter();
    const user = userEvent.setup();
    renderWithQuery(<PluginsSection />);

    await chooseRowAction(user, 'plugin-1', 'Manage version');

    expect(await screen.findByRole('heading', { name: `Manage ${PACKAGE} version` })).toBeInTheDocument();
    const current = screen.getByRole('heading', { name: 'Current version' }).closest('section');
    expect(current).toHaveTextContent('1.2.4');
    expect(current).toHaveTextContent('~1.2.0');
    expect(screen.getByRole('textbox', { name: 'Requested version or channel' })).toHaveValue('~1.2.0');

    await user.click(screen.getByRole('button', { name: 'Save update settings' }));
    expect(hoisted.updateInstalledPackagePolicyMock).toHaveBeenCalledWith({
      path: { packageName: PACKAGE },
      body: { requestedSpec: '~1.2.0', updateOverride: 'patch' },
    });
    expect(hoisted.apiMock).toHaveBeenCalledWith(`/api/plugins/installed/${ENCODED}/versions`);
    expect(hoisted.apiMock).not.toHaveBeenCalledWith('/api/plugins/installed/matter/versions');
  });

  it('plans and replaces the version of the installed npm package', async () => {
    installMatter();
    const user = userEvent.setup();
    renderWithQuery(<PluginsSection />);

    await chooseRowAction(user, 'plugin-1', 'Manage version');
    await user.click(await screen.findByRole('radio', { name: /^1\.3\.0 / }));
    expect(hoisted.dependencyPlanArgs).toEqual({
      path: { packageName: PACKAGE },
      query: { spec: '1.3.0', registryId: 'private' },
    });
    await user.click(screen.getByRole('button', { name: 'Update to 1.3.0' }));

    await waitFor(() =>
      expect(hoisted.replaceInstalledPackageMock).toHaveBeenCalledWith(
        expect.objectContaining({ path: { packageName: PACKAGE, version: '1.3.0' } }),
      ),
    );
  });

  it.each([
    ['the Details menu item', (user: UserEvent) => chooseRowAction(user, 'plugin-1', 'Details')],
    ['a row click', async (user: UserEvent) => user.click(await screen.findByText('matter'))],
  ])('shows the installed npm package from %s', async (_entry, open) => {
    installMatter();
    const user = userEvent.setup();
    renderWithQuery(<PluginsSection />);
    // The row offers details only once the npm record has loaded.
    await waitFor(() => expect(screen.getByText('https://packages.example.test', { selector: 'td' })).toBeVisible());

    await open(user);

    expect(await screen.findByText('Matter package details')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Install' })).not.toBeInTheDocument();
    expect(hoisted.apiMock).toHaveBeenCalledWith(`/api/plugins/marketplace/${ENCODED}?registryId=private`);

    await user.click(screen.getByRole('button', { name: 'Manage version' }));
    expect(await screen.findByRole('heading', { name: `Manage ${PACKAGE} version` })).toBeInTheDocument();
  });

  it('offers neither action for a ZIP copy that shares the npm package name', async () => {
    installMatter();
    hoisted.plugins = [
      ...hoisted.plugins,
      makePlugin({ id: 'plugin-zip', name: PACKAGE, pluginDirectory: 'matter-zip' }),
    ];
    const user = userEvent.setup();
    renderWithQuery(<PluginsSection />);
    await waitFor(() => expect(screen.getByText('https://packages.example.test', { selector: 'td' })).toBeVisible());

    const zipActions = document.querySelector('[data-cy="plugins-list-actions-button-plugin-zip"]') as HTMLElement;
    const npmRow = screen.getByText('matter').closest('tr') as HTMLElement;
    expect(npmRow).toHaveClass('cursor-pointer');
    expect(zipActions.closest('tr')).not.toHaveClass('cursor-pointer');
    await user.click(screen.getByText(PACKAGE));
    expect(hoisted.apiMock).not.toHaveBeenCalledWith(expect.stringContaining('/marketplace/'));

    await user.click(zipActions);

    expect(await screen.findByRole('menuitem', { name: 'Remove plugin' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Details' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Manage version' })).not.toBeInTheDocument();
  });
});
