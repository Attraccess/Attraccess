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
  useTranslations: () => ({ t: (key: string) => key }),
}));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => auth.permissions.has(permission) }),
}));

function Directory() {
  const groups = useResourcePluginSettingsGroups(7);
  return <SettingsDirectory groups={groups} searchLabel="search" emptyMessage="none" />;
}

function install(contributions: PluginSlotContribution[]) {
  const plugin = {
    getPluginName: () => 'test-plugin',
    getSlotContributions: () => contributions,
  } as AttraccessFrontendPlugin;
  usePluginState.setState({ plugins: [{ plugin, name: 'test' } as unknown as PluginManifestWithPlugin] });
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
