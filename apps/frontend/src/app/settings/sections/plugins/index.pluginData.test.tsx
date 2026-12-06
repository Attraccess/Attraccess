import '@testing-library/jest-dom/vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
// Register the shared API mocks before loading the component's feature modules.
import { chooseRowAction, hoisted, makeData, makePlugin, renderWithQuery } from './index.test.hoisted';
import { PluginsSection } from './index';

const MATTER_REASON = { en: 'Deleting it leaves every device in the Matter fabric.', de: 'Fabric weg.' };

/** An npm-installed plugin and what removing it takes, as the API lists them. */
function npmPlugin(plan: unknown[], packageName = 'Cool Plugin') {
  hoisted.plugins = [makePlugin({ pluginDirectory: 'npm-cool', status: 'loaded', error: null })];
  hoisted.removalPlan = plan;
  const installed = { name: packageName, version: '1.2.3', installPath: 'npm-cool', registryId: 'npm' };
  hoisted.apiMock.mockImplementation((url: string) =>
    Promise.resolve({ ok: true, json: async () => (url.endsWith('/api/plugins/installed') ? [installed] : []) }),
  );
}

async function openRemoval() {
  const user = userEvent.setup();
  renderWithQuery(<PluginsSection />);
  await chooseRowAction(user, 'plugin-1', 'Remove plugin');
  const dialog = await waitFor(() => {
    const element = document.querySelector('[data-cy="plugins-list-delete-confirmation-modal"]');
    expect(element).toBeInTheDocument();
    return element as HTMLElement;
  });
  return { user, dialog: within(dialog) };
}

const removeButton = () =>
  document.querySelector('[data-cy="plugins-list-delete-confirmation-delete-button"]') as HTMLButtonElement;

describe('PluginsSection plugin data', () => {
  describe('removing an uploaded plugin', () => {
    it('keeps its data by default and says so', async () => {
      hoisted.plugins = [makePlugin()];
      hoisted.pluginData = { 'plugin-1': makeData() };
      const { user, dialog } = await openRemoval();

      expect(dialog.getByText(/Its data is kept, however the plugin was installed/)).toBeInTheDocument();
      expect(dialog.getByRole('switch', { name: "Also delete the plugin's data permanently" })).not.toBeChecked();
      await user.click(removeButton());

      expect(hoisted.deleteMutateMock).toHaveBeenCalledWith({ path: { pluginId: 'plugin-1' } });
    });

    it('says it is loading the data, not dependencies, and keeps Remove disabled meanwhile', async () => {
      hoisted.plugins = [makePlugin()];
      hoisted.pluginDataLoading = true;
      await openRemoval();

      expect(screen.getByRole('status')).toHaveTextContent("Loading the plugin's data…");
      expect(removeButton()).toBeDisabled();
    });

    it('deletes its data when the admin chooses so, listing what goes', async () => {
      hoisted.plugins = [makePlugin()];
      hoisted.pluginData = { 'plugin-1': makeData() };
      const { user, dialog } = await openRemoval();

      await user.click(dialog.getByRole('switch', { name: "Also delete the plugin's data permanently" }));
      expect(document.querySelector('[data-cy="plugins-list-delete-data-warning"]')).toHaveTextContent(
        'Cool Plugin · 1 table, 2 readers, 0 BLE endpoints',
      );
      // The message no longer says the data is kept.
      expect(dialog.queryByText(/Its data is kept/)).not.toBeInTheDocument();
      await user.click(removeButton());

      expect(hoisted.deleteMutateMock).toHaveBeenCalledWith({
        path: { pluginId: 'plugin-1' },
        query: { deleteData: true },
      });
    });

    it('needs the plugin name typed before deleting protected data', async () => {
      hoisted.plugins = [makePlugin()];
      hoisted.pluginData = { 'plugin-1': makeData({ protected: true, protectionReason: MATTER_REASON }) };
      const { user, dialog } = await openRemoval();

      // Keeping the data never needs a confirmation.
      expect(removeButton()).not.toBeDisabled();
      await user.click(dialog.getByRole('switch', { name: "Also delete the plugin's data permanently" }));
      expect(dialog.getByText(new RegExp(MATTER_REASON.en))).toBeInTheDocument();
      expect(removeButton()).toBeDisabled();

      const field = document.querySelector('[data-cy="plugin-data-confirmation-Cool Plugin"]') as HTMLInputElement;
      await user.type(field, 'Cool Plugi');
      expect(removeButton()).toBeDisabled();
      await user.type(field, 'n');
      expect(removeButton()).not.toBeDisabled();
      await user.click(removeButton());

      expect(hoisted.deleteMutateMock).toHaveBeenCalledWith({
        path: { pluginId: 'plugin-1' },
        query: { deleteData: true, confirmation: 'Cool Plugin' },
      });
    });

    it('offers no data choice for a plugin without data', async () => {
      hoisted.plugins = [makePlugin()];
      const { dialog } = await openRemoval();

      expect(dialog.queryByRole('switch')).not.toBeInTheDocument();
      expect(dialog.queryByText(/Its data is kept/)).not.toBeInTheDocument();
    });
  });

  describe('removing an npm plugin', () => {
    const plan = (overrides: Record<string, unknown> = {}) => [
      { name: 'Cool Plugin', version: '1.2.3', installPath: 'npm-cool', data: makeData(overrides) },
    ];

    it('keeps its data by default', async () => {
      npmPlugin(plan());
      const { user } = await openRemoval();

      await waitFor(() => expect(removeButton()).not.toBeDisabled());
      await user.click(removeButton());

      expect(hoisted.removeGraphMock).toHaveBeenCalledWith({
        path: { packageName: 'Cool Plugin' },
        body: { approvedDependants: [] },
      });
    });

    it('asks for the plan and removes by the package name when it differs from the plugin name', async () => {
      npmPlugin(
        [{ name: '@acme/cool-plugin', version: '1.2.3', installPath: 'npm-cool', data: makeData({ protected: true }) }],
        '@acme/cool-plugin',
      );
      const { user, dialog } = await openRemoval();

      await waitFor(() => expect(removeButton()).not.toBeDisabled());
      expect(hoisted.removalPlanArgs).toEqual({ path: { packageName: '@acme/cool-plugin' } });
      expect(dialog.queryByText('Required by installed plugins')).not.toBeInTheDocument();
      await user.click(dialog.getByRole('switch', { name: "Also delete the plugin's data permanently" }));
      await user.type(
        document.querySelector('[data-cy="plugin-data-confirmation-Cool Plugin"]') as HTMLInputElement,
        'Cool Plugin',
      );
      await user.click(removeButton());

      expect(hoisted.removeGraphMock).toHaveBeenCalledWith({
        path: { packageName: '@acme/cool-plugin' },
        body: { approvedDependants: [], deleteData: true, confirmations: ['Cool Plugin'] },
      });
    });

    it('sends the same data choice and the typed confirmations as an uploaded plugin', async () => {
      npmPlugin(plan({ protected: true, protectionReason: MATTER_REASON }));
      const { user, dialog } = await openRemoval();

      await user.click(dialog.getByRole('switch', { name: "Also delete the plugin's data permanently" }));
      await user.type(
        document.querySelector('[data-cy="plugin-data-confirmation-Cool Plugin"]') as HTMLInputElement,
        'Cool Plugin',
      );
      await user.click(removeButton());

      expect(hoisted.removeGraphMock).toHaveBeenCalledWith({
        path: { packageName: 'Cool Plugin' },
        body: { approvedDependants: [], deleteData: true, confirmations: ['Cool Plugin'] },
      });
    });

    it('covers every plugin removed together with one choice and lists their data', async () => {
      const dependant = {
        name: 'Adapter',
        version: '1.0.0',
        installPath: 'npm-adapter',
        data: makeData({ pluginName: 'Adapter', pluginId: 'adapter-id', tables: [], readers: 1 }),
      };
      npmPlugin([...plan(), dependant]);
      const { user, dialog } = await openRemoval();

      expect(dialog.getByText(/The data of every plugin removed here is kept/)).toBeInTheDocument();
      await user.click(dialog.getByRole('switch', { name: 'Remove these dependent plugins too' }));
      await user.click(
        dialog.getByRole('switch', { name: 'Also delete the data of every plugin removed here permanently' }),
      );
      const warning = document.querySelector('[data-cy="plugins-list-delete-data-warning"]');
      expect(warning).toHaveTextContent('Cool Plugin · 1 table, 2 readers, 0 BLE endpoints');
      expect(warning).toHaveTextContent('Adapter · 0 tables, 1 reader, 0 BLE endpoints');
      await user.click(removeButton());

      expect(hoisted.removeGraphMock).toHaveBeenCalledWith({
        path: { packageName: 'Cool Plugin' },
        body: { approvedDependants: ['Adapter'], deleteData: true, confirmations: [] },
      });
    });

    it('warns after the reload when the data could not be deleted completely', async () => {
      npmPlugin(plan());
      hoisted.removeGraphMock.mockResolvedValue({ ok: true, dataDeletionIncomplete: ['Cool Plugin'] });
      const { user, dialog } = await openRemoval();
      await user.click(dialog.getByRole('switch', { name: "Also delete the plugin's data permanently" }));
      await user.click(removeButton());
      expect(hoisted.reloadPage).toHaveBeenCalledOnce();

      renderWithQuery(<PluginsSection />);

      expect(hoisted.warningToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'The data could not be deleted completely',
          description: expect.stringContaining('Cool Plugin'),
        }),
      );
    });
  });

  describe('data of removed plugins', () => {
    it('is hidden while no removed plugin left data', () => {
      renderWithQuery(<PluginsSection />);

      expect(document.querySelector('[data-cy="removed-plugin-data-section"]')).not.toBeInTheDocument();
    });

    it('lists the data of removed plugins, unnamed leftovers by id', () => {
      hoisted.removedData = [
        makeData({ pluginName: 'matter', pluginId: 'matter-id', installed: false, protected: true }),
        makeData({ pluginName: null, pluginId: 'npm-old', installed: false, tables: [], readers: 1 }),
      ];
      renderWithQuery(<PluginsSection />);

      const section = within(document.querySelector('[data-cy="removed-plugin-data-section"]') as HTMLElement);
      expect(section.getByRole('heading', { name: 'Data of removed plugins' })).toBeInTheDocument();
      expect(section.getByText('matter')).toBeInTheDocument();
      expect(section.getByText('Protected data')).toBeInTheDocument();
      expect(section.getByText('Unknown plugin (npm-old)')).toBeInTheDocument();
    });

    it('deletes unprotected data after the confirmation', async () => {
      hoisted.removedData = [makeData({ pluginName: 'demo', pluginId: 'demo-id', installed: false })];
      const user = userEvent.setup();
      renderWithQuery(<PluginsSection />);

      await user.click(document.querySelector('[data-cy="removed-plugin-data-actions-demo-id"]') as Element);
      await user.click(await screen.findByRole('menuitem', { name: 'Delete data' }));
      await user.click(
        await waitFor(() => document.querySelector('[data-cy="removed-plugin-data-delete-confirm"]') as Element),
      );

      expect(hoisted.deleteRemovedDataMock).toHaveBeenCalledWith({ path: { pluginId: 'demo-id' }, body: {} });
      await waitFor(() => expect(hoisted.successToast).toHaveBeenCalledWith({ title: 'Data deleted' }));
    });

    it('needs the plugin name typed to delete protected data', async () => {
      hoisted.removedData = [
        makeData({
          pluginName: 'matter',
          pluginId: 'matter-id',
          installed: false,
          protected: true,
          protectionReason: MATTER_REASON,
        }),
      ];
      const user = userEvent.setup();
      renderWithQuery(<PluginsSection />);

      await user.click(document.querySelector('[data-cy="removed-plugin-data-actions-matter-id"]') as Element);
      await user.click(await screen.findByRole('menuitem', { name: 'Delete data' }));
      const confirm = await waitFor(
        () => document.querySelector('[data-cy="removed-plugin-data-delete-confirm"]') as HTMLButtonElement,
      );
      expect(confirm).toBeDisabled();
      await user.type(document.querySelector('[data-cy="plugin-data-confirmation-matter"]') as Element, 'matter');
      expect(confirm).not.toBeDisabled();
      await user.click(confirm);

      expect(hoisted.deleteRemovedDataMock).toHaveBeenCalledWith({
        path: { pluginId: 'matter-id' },
        body: { confirmation: 'matter' },
      });
    });
  });
});
