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

/** Waits for the element with this data-cy and returns it. */
async function findByDataCy<T extends Element = HTMLElement>(dataCy: string) {
  return waitFor(() => {
    const element = document.querySelector(`[data-cy="${dataCy}"]`);
    expect(element).toBeInTheDocument();
    return element as T;
  });
}

/** Opens the confirmation for deleting the data of the removed plugin `pluginId`; returns its Delete button. */
async function openDataDeletion(pluginId: string) {
  const user = userEvent.setup();
  renderWithQuery(<PluginsSection />);
  await user.click(await findByDataCy(`removed-plugin-data-actions-${pluginId}`));
  await user.click(await screen.findByRole('menuitem', { name: 'Delete data' }));
  const confirm = await findByDataCy<HTMLButtonElement>('removed-plugin-data-delete-confirm');
  return { user, confirm };
}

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

    it('keeps its data when the switch is turned on and off again', async () => {
      hoisted.plugins = [makePlugin()];
      hoisted.pluginData = { 'plugin-1': makeData() };
      const { user, dialog } = await openRemoval();

      const toggle = dialog.getByRole('switch', { name: "Also delete the plugin's data permanently" });
      await user.click(toggle);
      await user.click(toggle);
      expect(toggle).not.toBeChecked();
      expect(document.querySelector('[data-cy="plugins-list-delete-data-warning"]')).not.toBeInTheDocument();
      await user.click(removeButton());

      expect(hoisted.deleteMutateMock).toHaveBeenCalledWith({ path: { pluginId: 'plugin-1' } });
    });

    it('says the data is kept when it cannot load the data, and still removes the plugin', async () => {
      hoisted.plugins = [makePlugin()];
      hoisted.pluginDataError = { body: { message: 'Storage records unavailable' } };
      const { user, dialog } = await openRemoval();

      const alert = document.querySelector('[data-cy="plugins-list-delete-data-load-error"]');
      expect(dialog.getByText("The plugin's data could not be loaded")).toBeInTheDocument();
      expect(alert).toHaveTextContent('Storage records unavailable Removing the plugin keeps its data.');
      expect(dialog.queryByRole('switch')).not.toBeInTheDocument();
      expect(removeButton()).not.toBeDisabled();
      await user.click(removeButton());

      expect(hoisted.deleteMutateMock).toHaveBeenCalledWith({ path: { pluginId: 'plugin-1' } });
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

    it('keeps the data when a refetch disables the switch after it was turned on', async () => {
      hoisted.plugins = [makePlugin()];
      hoisted.pluginData = { 'plugin-1': makeData({ protected: true, protectionReason: MATTER_REASON }) };
      const { user, dialog } = await openRemoval();
      await user.click(dialog.getByRole('switch', { name: "Also delete the plugin's data permanently" }));

      // The data is refetched while the dialog is open: the host now has no record of the plugin's tables.
      hoisted.pluginData = { 'plugin-1': makeData({ storageUnknown: true }) };
      const field = document.querySelector('[data-cy="plugin-data-confirmation-Cool Plugin"]') as HTMLInputElement;
      await user.type(field, 'C');
      await waitFor(() =>
        expect(dialog.getByRole('switch', { name: "Also delete the plugin's data permanently" })).toBeDisabled(),
      );
      expect(dialog.getByRole('switch', { name: "Also delete the plugin's data permanently" })).not.toBeChecked();
      await user.click(removeButton());

      expect(hoisted.deleteMutateMock).toHaveBeenCalledWith({ path: { pluginId: 'plugin-1' } });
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
      const { user, dialog } = await openRemoval();

      await waitFor(() => expect(removeButton()).not.toBeDisabled());
      expect(dialog.getByRole('switch', { name: "Also delete the plugin's data permanently" })).not.toBeChecked();
      expect(dialog.getByText(/Its data is kept, however the plugin was installed/)).toBeInTheDocument();
      await user.click(removeButton());

      expect(hoisted.removeGraphMock).toHaveBeenCalledWith({
        path: { packageName: 'Cool Plugin' },
        body: { approvedDependants: [] },
      });
    });

    it('offers no data choice for a plugin without data', async () => {
      npmPlugin(plan({ tables: [], readers: 0, hasData: false }));
      const { dialog } = await openRemoval();

      await waitFor(() => expect(removeButton()).not.toBeDisabled());
      expect(dialog.queryByRole('switch')).not.toBeInTheDocument();
      expect(dialog.queryByText(/Its data is kept/)).not.toBeInTheDocument();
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
        dialog.getByRole('switch', { name: 'Also permanently delete the data of every plugin removed here' }),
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

    it('lists which plugins removed together have protected data, and needs the protected one named', async () => {
      const adapter = {
        name: 'Adapter',
        version: '1.0.0',
        installPath: 'npm-adapter',
        data: makeData({
          pluginName: 'Adapter',
          pluginId: 'adapter-id',
          protected: true,
          protectionReason: MATTER_REASON,
        }),
      };
      npmPlugin([...plan(), adapter]);
      const { user, dialog } = await openRemoval();

      // The switch is off, yet the dialog already says which plugins have data and which is protected.
      const list = await findByDataCy('plugins-list-delete-data-list');
      expect(list).toHaveTextContent('Cool Plugin · 1 table, 2 readers, 0 BLE endpoints');
      expect(list).toHaveTextContent('Adapter · 1 table, 2 readers, 0 BLE endpoints Protected data');
      expect(within(list).getAllByText('Protected data')).toHaveLength(1);

      await user.click(dialog.getByRole('switch', { name: 'Remove these dependent plugins too' }));
      await user.click(
        dialog.getByRole('switch', { name: 'Also permanently delete the data of every plugin removed here' }),
      );
      expect(removeButton()).toBeDisabled();
      expect(document.querySelector('[data-cy="plugin-data-confirmation-Cool Plugin"]')).not.toBeInTheDocument();
      await user.type(
        document.querySelector('[data-cy="plugin-data-confirmation-Adapter"]') as HTMLInputElement,
        'Adapter',
      );
      expect(removeButton()).not.toBeDisabled();
      await user.click(removeButton());

      expect(hoisted.removeGraphMock).toHaveBeenCalledWith({
        path: { packageName: 'Cool Plugin' },
        body: { approvedDependants: ['Adapter'], deleteData: true, confirmations: ['Adapter'] },
      });
    });

    it('disables the switch for all when one plugin removed together has no record of its tables', async () => {
      const legacy = {
        name: 'Legacy',
        version: '1.0.0',
        installPath: 'npm-legacy',
        data: makeData({
          pluginName: 'Legacy',
          pluginId: 'legacy-id',
          tables: [],
          readers: 0,
          hasData: false,
          storageUnknown: true,
        }),
      };
      npmPlugin([...plan(), legacy]);
      const { dialog } = await openRemoval();

      const toggle = await waitFor(() =>
        dialog.getByRole('switch', { name: 'Also permanently delete the data of every plugin removed here' }),
      );
      expect(toggle).toBeDisabled();
      expect(toggle).toHaveAccessibleDescription(/The data of Legacy cannot be deleted here/);
      expect(toggle).toHaveAccessibleDescription(
        /The data of the other plugins removed here is kept too; you can delete it afterwards under “Data of removed plugins”/,
      );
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

    it('says so when the data of removed plugins cannot be loaded', async () => {
      hoisted.removedData = new Error('Request failed');
      renderWithQuery(<PluginsSection />);

      expect(await screen.findByText('The data of removed plugins could not be loaded')).toBeInTheDocument();
      expect(document.querySelector('[data-cy="removed-plugin-data-section"]')).not.toBeInTheDocument();
    });

    it('lists the data of removed plugins, unnamed leftovers by id', async () => {
      hoisted.removedData = [
        makeData({ pluginName: 'matter', pluginId: 'matter-id', installed: false, protected: true }),
        makeData({ pluginName: null, pluginId: 'npm-old', installed: false, tables: [], readers: 1 }),
      ];
      renderWithQuery(<PluginsSection />);

      const section = within(await findByDataCy('removed-plugin-data-section'));
      expect(section.getByRole('heading', { name: 'Data of removed plugins' })).toBeInTheDocument();
      expect(section.getByText('matter')).toBeInTheDocument();
      expect(section.getByText('Protected data')).toBeInTheDocument();
      expect(section.getByText('Unknown plugin (npm-old)')).toBeInTheDocument();
    });

    it('offers no delete for data whose tables the host has no record of, and says why', async () => {
      hoisted.removedData = [
        makeData({ pluginName: 'legacy', pluginId: 'legacy-id', installed: false, storageUnknown: true }),
      ];
      renderWithQuery(<PluginsSection />);

      expect(await findByDataCy('removed-plugin-data-storage-unknown-legacy-id')).toHaveTextContent(
        "Cannot be deleted here: Attraccess has no record of this plugin's tables.",
      );
      expect(document.querySelector('[data-cy="removed-plugin-data-actions-legacy-id"]')).not.toBeInTheDocument();
    });

    it('deletes unprotected data after the confirmation and reloads the list', async () => {
      hoisted.removedData = [makeData({ pluginName: 'demo', pluginId: 'demo-id', installed: false })];
      const { user, confirm } = await openDataDeletion('demo-id');
      expect(screen.getByText('Delete the data of demo?')).toBeInTheDocument();
      hoisted.removedData = [];
      await user.click(confirm);

      expect(hoisted.deleteRemovedDataMock).toHaveBeenCalledWith({ path: { pluginId: 'demo-id' }, body: {} });
      await waitFor(() => expect(hoisted.successToast).toHaveBeenCalledWith({ title: 'Data deleted' }));
      // The list is fetched again and, now empty, hidden.
      await waitFor(() =>
        expect(document.querySelector('[data-cy="removed-plugin-data-section"]')).not.toBeInTheDocument(),
      );
    });

    it('names a leftover without a recorded name by its id', async () => {
      hoisted.removedData = [makeData({ pluginName: null, pluginId: 'npm-old', installed: false })];
      hoisted.deleteRemovedDataMock.mockResolvedValue({ ok: true, dataDeletionIncomplete: ['npm-old'] });
      const { user, confirm } = await openDataDeletion('npm-old');

      expect(screen.getByText('Delete the data of the unknown plugin npm-old?')).toBeInTheDocument();
      await user.click(confirm);

      await waitFor(() =>
        expect(hoisted.warningToast).toHaveBeenCalledWith({
          title: 'The data could not be deleted completely',
          description:
            'What is left of the data of the unknown plugin npm-old is listed under “Data of removed plugins”.',
        }),
      );
    });

    it('warns when the data could not be deleted completely', async () => {
      hoisted.removedData = [makeData({ pluginName: 'demo', pluginId: 'demo-id', installed: false })];
      hoisted.deleteRemovedDataMock.mockResolvedValue({ ok: true, dataDeletionIncomplete: ['demo'] });
      const { user, confirm } = await openDataDeletion('demo-id');
      await user.click(confirm);

      await waitFor(() =>
        expect(hoisted.warningToast).toHaveBeenCalledWith({
          title: 'The data could not be deleted completely',
          description: 'What is left of the data of demo is listed under “Data of removed plugins”.',
        }),
      );
      expect(hoisted.successToast).not.toHaveBeenCalled();
    });

    it('reports a failed delete with the server reason and keeps the row', async () => {
      hoisted.removedData = [makeData({ pluginName: 'demo', pluginId: 'demo-id', installed: false })];
      hoisted.deleteRemovedDataMock.mockRejectedValue({ status: 409, body: { message: 'The plugin is installed' } });
      const { user, confirm } = await openDataDeletion('demo-id');
      await user.click(confirm);

      await waitFor(() =>
        expect(hoisted.errorToast).toHaveBeenCalledWith({
          title: 'The data could not be deleted',
          description: 'The plugin is installed',
        }),
      );
      expect(hoisted.successToast).not.toHaveBeenCalled();
      expect(document.querySelector('[data-cy="removed-plugin-data-section"]')).toBeInTheDocument();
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
      const { user, confirm } = await openDataDeletion('matter-id');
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
