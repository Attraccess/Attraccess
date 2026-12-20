import '@testing-library/jest-dom/vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
// Register the shared API mocks before loading the component's feature modules.
import { hoisted, makeData, makePlugin, renderWithQuery } from './index.test.hoisted';
import { PluginsSection } from './index';

const LEGACY_ERROR =
  'Plugin Cool Plugin targets Attraccess 1.9.0 and the plugin SDK 1.x, which this host no longer supports. ' +
  'Migration guide: https://docs.attraccess.com/#/en/plugins/migrating-to-2';

/** A refused 1.x ZIP copy next to a valid 2.0 npm copy of the same plugin, as the API lists them after an upgrade. */
function legacyAndCurrentCopies() {
  hoisted.plugins = [
    makePlugin({
      id: 'legacy-id',
      version: '1.0.0',
      pluginDirectory: 'cool-legacy',
      status: 'error',
      refused: true,
      error: LEGACY_ERROR,
    }),
    makePlugin({ id: 'current-id', version: '2.0.0', pluginDirectory: 'npm-cool', status: 'loaded', error: null }),
  ];
  const installed = { name: 'Cool Plugin', version: '2.0.0', installPath: 'npm-cool', registryId: 'npm' };
  hoisted.apiMock.mockImplementation((url: string) =>
    Promise.resolve({ ok: true, json: async () => (url.endsWith('/api/plugins/installed') ? [installed] : []) }),
  );
}

async function openRemoval(pluginId: string) {
  const user = userEvent.setup();
  renderWithQuery(<PluginsSection />);
  await user.click(document.querySelector(`[data-cy="plugins-list-actions-button-${pluginId}"]`) as Element);
  await user.click(document.querySelector(`[data-cy="plugins-list-delete-plugin-button-${pluginId}"]`) as Element);
  const message = await waitFor(() => {
    const element = document.querySelector('[data-cy="plugins-list-delete-confirmation-message"]');
    expect(element).toBeInTheDocument();
    return element as HTMLElement;
  });
  return { user, message };
}

describe('PluginsSection with refused plugins', () => {
  it('lists a refused copy and a valid copy of the same name as two rows', async () => {
    legacyAndCurrentCopies();
    renderWithQuery(<PluginsSection />);

    expect(screen.getAllByText('Cool Plugin')).toHaveLength(2);
    expect(screen.getByText('Refused')).toBeInTheDocument();
    expect(screen.getByText('Loaded')).toBeInTheDocument();
    expect(document.querySelector('[data-cy="plugins-list-actions-button-legacy-id"]')).toBeInTheDocument();
    expect(document.querySelector('[data-cy="plugins-list-actions-button-current-id"]')).toBeInTheDocument();
  });

  it('explains a refused plugin and offers to remove it instead of a retry', async () => {
    legacyAndCurrentCopies();
    const user = userEvent.setup();
    renderWithQuery(<PluginsSection />);

    await user.click(screen.getByRole('button', { name: 'View load error for Cool Plugin' }));
    expect(await screen.findByRole('heading', { name: 'Attraccess refused Cool Plugin' })).toBeInTheDocument();
    const dialog = document.querySelector('[data-cy="plugins-list-load-error-modal"]') as HTMLElement;
    expect(within(dialog).getByText(LEGACY_ERROR)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Retry and restart' })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Remove plugin' }));

    const message = await waitFor(() => {
      const element = document.querySelector('[data-cy="plugins-list-delete-confirmation-message"]');
      expect(element).toBeInTheDocument();
      return element;
    });
    expect(message).toHaveTextContent('Remove the refused plugin Cool Plugin?');
    expect(hoisted.retryMutateAsyncMock).not.toHaveBeenCalled();
  });

  it('opens only the load error from the keyboard on the status of a failed npm plugin, and its details from its row', async () => {
    legacyAndCurrentCopies();
    hoisted.plugins = [
      makePlugin({ id: 'current-id', version: '2.0.0', pluginDirectory: 'npm-cool', status: 'error', error: 'boom' }),
    ];
    const detailRequests = () =>
      hoisted.apiMock.mock.calls.filter(([url]) => String(url).includes('/marketplace/')).length;
    const user = userEvent.setup();
    renderWithQuery(<PluginsSection />);

    const status = await screen.findByRole('button', { name: 'View load error for Cool Plugin' });
    await waitFor(() => expect(status.closest('tr')).toHaveClass('cursor-pointer'));
    // Enter on the button, then the click a browser or screen reader sends for it (`detail` 0).
    for (const event of [
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      new KeyboardEvent('keyup', { key: 'Enter', bubbles: true, cancelable: true }),
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }),
    ]) {
      await act(async () => void status.dispatchEvent(event));
    }
    expect(await screen.findByText('boom')).toBeInTheDocument();
    expect(detailRequests()).toBe(0);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByText('boom')).not.toBeInTheDocument());

    await user.click(screen.getByText('2.0.0'));
    await waitFor(() => expect(detailRequests()).toBeGreaterThan(0));
  });

  it('deletes the refused ZIP copy by id, never the npm package of the same name', async () => {
    legacyAndCurrentCopies();
    const { user } = await openRemoval('legacy-id');

    await user.click(document.querySelector('[data-cy="plugins-list-delete-confirmation-delete-button"]') as Element);

    expect(hoisted.deleteMutateMock).toHaveBeenCalledWith({ path: { pluginId: 'legacy-id' } });
    expect(hoisted.removeGraphMock).not.toHaveBeenCalled();
  });

  it('keeps the data of a refused plugin whose tables the host has no record of, and says why', async () => {
    legacyAndCurrentCopies();
    hoisted.pluginData = {
      'legacy-id': makeData({ pluginId: 'legacy-id', tables: [], readers: 0, hasData: false, storageUnknown: true }),
    };
    const { message } = await openRemoval('legacy-id');

    expect(message).toHaveTextContent('Remove the refused plugin Cool Plugin? Its files are removed without running');
    expect(message).not.toHaveTextContent('keeps running');
    expect(message).toHaveTextContent('Its data is kept');
    const toggle = screen.getByRole('switch', { name: "Also delete the plugin's data permanently" });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAccessibleDescription(/Attraccess has no record of its tables/);
    expect(document.querySelector('[data-cy="plugins-list-delete-data-unavailable"]')).toHaveTextContent(
      'Attraccess has no record of its tables',
    );
  });
});
