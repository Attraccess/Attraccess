import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  RESOURCE_SETTINGS_SLOT,
  type AttraccessFrontendPlugin,
  type PluginSlotContribution,
  type ResourceSettingsContribution,
} from '@attraccess/plugins-frontend-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsDirectory } from '../../components/settingsDirectory';
import usePluginState, { PluginManifestWithPlugin } from './plugin.state';
import { useResourcePluginSettingsGroups } from './useResourcePluginSettingsGroups';

const auth = vi.hoisted(() => ({ permissions: new Set<string>() }));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({
    t: (key: string, params?: { plugin?: string }) => (params?.plugin ? `${key}:${params.plugin}` : key),
  }),
}));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => auth.permissions.has(permission) }),
}));

function Directory() {
  const groups = useResourcePluginSettingsGroups(7);
  return <SettingsDirectory groups={groups} searchLabel="search" emptyMessage="none" />;
}

function manifest(name: string, contributions: PluginSlotContribution[]) {
  const plugin = {
    getPluginName: () => `${name}-plugin@1.0.0`,
    getSlotContributions: () => contributions,
  } as AttraccessFrontendPlugin;
  return { plugin, name } as unknown as PluginManifestWithPlugin;
}

function install(contributions: PluginSlotContribution[]) {
  usePluginState.setState({ plugins: [manifest('test', contributions)] });
}

describe('resource settings plugin groups', () => {
  beforeEach(() => {
    auth.permissions = new Set(['resources.update']);
    usePluginState.setState({ plugins: [] });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows settingsItems as a group of entries that open inline with the resource context', () => {
    const render = vi.fn(() => <div>Rules editor</div>);
    const contribution: ResourceSettingsContribution = {
      slotId: RESOURCE_SETTINGS_SLOT,
      key: 'multi',
      title: 'Plugin title',
      groupLabel: 'Reservations',
      render: () => <div>Fallback form</div>,
      settingsItems: [
        { key: 'rules', title: 'Booking rules', description: 'Steps', searchTerms: ['Puffer'], render },
        { key: 'hours', title: 'Bookable hours', description: 'Weekdays', render: () => <div>Hours</div> },
      ],
    };
    install([contribution]);
    renderDirectory();
    expect(screen.getByText('Reservations')).toBeInTheDocument();
    expect(screen.getByText('Booking rules')).toBeInTheDocument();
    expect(screen.getByText('Bookable hours')).toBeInTheDocument();
    expect(screen.queryByText('Fallback form')).not.toBeInTheDocument();
    expect(render).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Booking rules'));
    expect(screen.getByText('Rules editor')).toBeInTheDocument();
    expect(render).toHaveBeenCalledWith({ resourceId: 7 });
  });

  it('finds an entry through its search terms', () => {
    install([
      {
        slotId: RESOURCE_SETTINGS_SLOT,
        title: 'P',
        render: () => null,
        settingsItems: [{ key: 'a', title: 'Alpha', description: 'one', searchTerms: ['Puffer'], render: () => null }],
      } as ResourceSettingsContribution,
    ]);
    renderDirectory();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'puffer' } });
    expect(screen.getByText('Alpha').closest('[hidden]')).toBeNull();
  });

  it('renders a contribution without settingsItems as one entry with its render()', () => {
    install([{ slotId: RESOURCE_SETTINGS_SLOT, key: 'old', title: 'Old plugin', render: () => <div>Old form</div> }]);
    renderDirectory();
    expect(screen.getAllByText('Old plugin').length).toBeGreaterThan(0);
    // Named by the manifest, not by the plugin's internal name with its version.
    expect(screen.getByText('pluginEntryDescription:test')).toBeInTheDocument();
    fireEvent.click(screen.getAllByText('Old plugin').at(-1) as HTMLElement);
    expect(screen.getByText('Old form')).toBeInTheDocument();
  });

  it('isolates a throwing entry from the page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    install([
      {
        slotId: RESOURCE_SETTINGS_SLOT,
        title: 'P',
        render: () => null,
        settingsItems: [
          {
            key: 'bad',
            title: 'Broken',
            description: 'x',
            render: () => {
              throw new Error('plugin failed');
            },
          },
          { key: 'ok', title: 'Fine', description: 'y', render: () => <div>Works</div> },
        ],
      } as ResourceSettingsContribution,
    ]);
    renderDirectory();
    fireEvent.click(screen.getByText('Broken'));
    fireEvent.click(screen.getByText('Fine'));
    expect(screen.getByText('Works')).toBeInTheDocument();
  });

  it('drops malformed plugin data instead of crashing the page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const BrokenIcon = () => {
      throw new Error('icon failed');
    };
    install([
      {
        slotId: RESOURCE_SETTINGS_SLOT,
        key: 'bad',
        title: 'Bad plugin',
        render: () => <div>Bad fallback</div>,
        settingsItems: [
          null,
          5,
          { key: '', title: 'No key', description: 'x', render: () => null },
          { key: 'no-render', title: 'No render', description: 'x' },
          {
            key: 'ok',
            title: 'Kept',
            description: 7,
            searchTerms: 5,
            icon: <BrokenIcon />,
            render: () => <p>Kept body</p>,
          },
          { key: 'ok', title: 'Repeated key', description: 'x', render: () => null },
          // Not a React element: the row shows without an icon.
          { key: 'object-icon', title: 'Object icon', description: 'x', icon: { a: 1 }, render: () => null },
        ],
      } as unknown as ResourceSettingsContribution,
      {
        slotId: RESOURCE_SETTINGS_SLOT,
        key: 'none',
        title: 'Only bad items',
        render: () => <div>Only fallback</div>,
        settingsItems: [{ title: 'No key' }],
      } as unknown as ResourceSettingsContribution,
    ]);
    renderDirectory();
    expect(screen.getByText('Kept')).toBeInTheDocument();
    expect(screen.getByText('Object icon')).toBeInTheDocument();
    for (const dropped of ['No key', 'No render', 'Repeated key']) expect(screen.queryByText(dropped)).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'kept' } });
    fireEvent.click(screen.getByText('Kept'));
    expect(screen.getByText('Kept body')).toBeInTheDocument();
    // A contribution whose items are all unusable falls back to one entry with its render().
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
    fireEvent.click(screen.getAllByText('Only bad items').at(-1) as HTMLElement);
    expect(screen.getByText('Only fallback')).toBeInTheDocument();
  });

  it('keeps contributions of two plugins with the same key apart', () => {
    const contribution = (body: string): PluginSlotContribution => ({
      slotId: RESOURCE_SETTINGS_SLOT,
      key: 'settings',
      title: body,
      render: () => <div>{`${body} body`}</div>,
    });
    usePluginState.setState({
      plugins: [manifest('one', [contribution('First')]), manifest('two', [contribution('Second')])],
    });
    renderDirectory();
    fireEvent.click(screen.getAllByText('First').at(-1) as HTMLElement);
    expect(screen.getByText('First body')).toBeInTheDocument();
    expect(screen.queryByText('Second body')).toBeNull();
  });

  it('adds nothing without resources.update', () => {
    auth.permissions.clear();
    const body = vi.fn(() => <div>Body</div>);
    install([{ slotId: RESOURCE_SETTINGS_SLOT, title: 'P', render: body }]);
    renderDirectory();
    expect(screen.queryByText('P')).not.toBeInTheDocument();
    expect(body).not.toHaveBeenCalled();
  });
});

function renderDirectory() {
  render(<Directory />);
}
