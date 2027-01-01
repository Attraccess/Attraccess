import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  AttraccessFrontendPlugin,
  RESOURCE_OVERVIEW_SLOT,
  type ResourceOverviewContribution,
} from '@attraccess/plugins-frontend-sdk';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import usePluginState, { PluginManifestWithPlugin } from '../../../plugins/plugin.state';
import { NeedsAttentionButton } from './components/NeedsAttentionButton';
import { OverviewSectionsProvider } from './model/OverviewSectionsProvider';
import type { OverviewSectionDef } from './model/types';
import { ResourceOverviewTab } from './ResourceOverviewTab';

const state = vi.hoisted(() => ({
  phone: false,
  canUpdate: true,
  core: [] as OverviewSectionDef[],
}));
vi.mock('../../../../hooks/useIsDesktop', () => ({ useMediaQuery: () => state.phone }));
vi.mock('./model/useResourceViewer', () => ({
  useResourceViewer: () => ({
    canUpdate: state.canUpdate,
    canManageMaintenance: false,
    isIntroducer: false,
    canManageAccess: false,
  }),
}));
vi.mock('./model/useCoreSections', () => ({ useCoreSections: () => state.core }));
vi.mock('./components/ActionCard', () => ({ ActionCard: () => <div>Action card</div> }));
vi.mock('./components/TodayStrip', () => ({ TodayStrip: () => null }));

function install(...contributions: Array<Partial<ResourceOverviewContribution>>) {
  const plugin = {
    getPluginName: () => 'test-plugin',
    getSlotContributions: () =>
      contributions.map((contribution, index) => ({
        slotId: RESOURCE_OVERVIEW_SLOT,
        key: `c${index}`,
        render: () => null,
        ...contribution,
      })),
  } as unknown as AttraccessFrontendPlugin;
  usePluginState.setState({ plugins: [{ name: 'test', plugin } as unknown as PluginManifestWithPlugin] });
}

function mount() {
  return render(
    <MemoryRouter>
      <OverviewSectionsProvider resourceId={11}>
        <NeedsAttentionButton />
        <ResourceOverviewTab />
      </OverviewSectionsProvider>
    </MemoryRouter>,
  );
}

const section = (key: string) => document.querySelector(`[data-cy="resource-summary-${key}"]`);

beforeEach(() => {
  state.phone = false;
  state.canUpdate = true;
  state.core = [];
  usePluginState.setState({ plugins: [] });
  if (!Element.prototype.getAnimations)
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('resource overview sections', () => {
  it('renders a body-only contribution as is, with the resource context', () => {
    const body = vi.fn(() => <div>Plugin overview</div>);
    install({ render: body });

    mount();

    expect(screen.getByText('Plugin overview')).toBeInTheDocument();
    expect(body).toHaveBeenCalledWith({ resourceId: 11 });
    expect(document.querySelector('[data-cy^="resource-card-"]')).toBeNull();
    expect(document.querySelector('[data-cy="resource-manager-region"]')).toBeNull();
  });

  it('shows a manage section as a tile that opens its body in a drawer', async () => {
    install({
      zone: 'manage',
      title: 'Controller',
      useSection: () => ({ summary: { value: 'Offline', count: 1, tone: 'danger' } }),
      render: () => <div>Controller details</div>,
    });

    mount();

    const tile = screen.getByRole('button', { name: /Controller/ });
    expect(tile).toHaveAttribute('aria-haspopup', 'dialog');
    expect(tile).toHaveTextContent('Offline');
    expect(screen.queryByText('Controller details')).toBeNull();
    fireEvent.click(tile);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Controller details')).toBeInTheDocument();
  });

  it.each([false, true])(
    'puts a controls section into an open card right below the action card (phone: %s)',
    (phone) => {
      state.phone = phone;
      install({ zone: 'controls', title: 'Machine', render: () => <div>Machine controls</div> });

      mount();

      const card = screen.getByRole('region', { name: 'Machine' });
      expect(within(card).getByText('Machine controls')).toBeInTheDocument();
      expect(card.previousElementSibling).toHaveTextContent('Action card');
    },
  );

  it('collects attention items and offers them next to the tabs', async () => {
    install({
      zone: 'manage',
      title: 'Controller',
      useSection: () => ({
        attention: [
          { id: 'a', severity: 'warning', title: 'Almost full' },
          { id: 'b', severity: 'danger', title: 'Not reachable', action: { label: 'Fix', href: '/fix' } },
        ],
      }),
    });

    mount();

    const items = [...document.querySelectorAll('[data-cy="resource-attention-item"]')];
    expect(items.map((item) => item.getAttribute('data-severity'))).toEqual(['danger', 'warning']);
    fireEvent.click(screen.getByRole('button', { name: '2 need attention' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Fix' })).toBeInTheDocument();
  });

  it('hides manager sections from other viewers and empty sections from everyone', () => {
    state.canUpdate = false;
    install(
      { zone: 'reference', audience: 'managers', title: 'Secret', render: () => <div>secret body</div> },
      { zone: 'reference', title: 'Nothing', useSection: () => ({ isEmpty: true }) },
    );

    mount();

    expect(screen.queryByText('Secret')).toBeNull();
    expect(screen.queryByText('Nothing')).toBeNull();
  });

  it('hides only the section whose hook throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    install(
      {
        zone: 'reference',
        title: 'Broken',
        useSection: () => {
          throw new Error('hook failed');
        },
      },
      { zone: 'reference', title: 'Fine', render: () => <div>fine body</div> },
    );

    mount();

    expect(screen.queryByText('Broken')).toBeNull();
    expect(screen.getByText('fine body')).toBeInTheDocument();
    expect(screen.getByText('Action card')).toBeInTheDocument();
  });

  it('hides only the section whose body throws, card included', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    install(
      {
        zone: 'reference',
        title: 'Broken',
        render: () => {
          throw new Error('body failed');
        },
      },
      { zone: 'reference', title: 'Fine', render: () => <div>fine body</div> },
    );

    mount();

    expect(screen.queryByText('Broken')).toBeNull();
    expect(screen.getByText('fine body')).toBeInTheDocument();
  });

  it('shows summary cards on a phone, with the fallback body below them', () => {
    state.phone = true;
    install(
      { zone: 'schedule', title: 'This week', useSection: () => ({ summary: { value: 'Free today' } }) },
      { render: () => <div>old plugin</div> },
    );

    mount();

    const card = section('plugin:test:c0') as HTMLElement;
    expect(card).toHaveTextContent('Free today');
    expect(card.compareDocumentPosition(screen.getByText('old plugin'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('quotes the most urgent problem on a phone, and a plugin cannot call it blocking', () => {
    state.phone = true;
    install({
      zone: 'manage',
      useSection: () => ({
        attention: [
          { id: 'a', severity: 'warning', title: 'Almost full' },
          // Not part of the contract: only the host knows what refuses a start.
          { id: 'b', severity: 'danger', title: 'Not reachable', blocking: true } as never,
        ],
      }),
    });

    mount();

    const quote = document.querySelector('[data-cy="resource-attention-card"]');
    expect(quote).toHaveTextContent('Not reachable');
    expect(quote).toHaveTextContent('+1 more');
    expect(quote).not.toHaveTextContent('blocking');
  });

  it('keeps a manage section without an audience from viewers who may not update the resource', () => {
    state.canUpdate = false;
    const useSection = vi.fn(() => ({ summary: { value: 'Offline' } }));
    install({ zone: 'manage', title: 'Controller', useSection });

    mount();

    expect(section('plugin:test:c0')).toBeNull();
    expect(useSection).not.toHaveBeenCalled();
  });

  it('drops a manage tile whose body throws on a phone, and keeps the rest of the page', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.phone = true;
    install(
      {
        zone: 'manage',
        title: 'Broken',
        useSection: () => ({ summary: { value: 'Looks fine' } }),
        render: () => {
          throw new Error('body failed');
        },
      },
      {
        zone: 'manage',
        title: 'Controller',
        useSection: () => ({
          summary: { value: 'Offline' },
          attention: [{ id: 'a', severity: 'warning', title: 'Almost full' }],
        }),
      },
    );

    mount();
    fireEvent.click(section('plugin:test:c0') as HTMLElement);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The drawer did render the body, which threw.
    expect(logged).toHaveBeenCalled();
    expect(section('plugin:test:c0')).toBeNull();
    expect(section('plugin:test:c1')).toHaveTextContent('Offline');
    expect(document.querySelector('[data-cy="resource-attention-card"]')).toHaveTextContent('Almost full');
    expect(screen.getByText('Action card')).toBeInTheDocument();
  });

  it('renders old body-only plugins in the fallback area, not in the manager region', () => {
    install(
      { zone: 'manage', title: 'Controller', useSection: () => ({ summary: { value: 'Online' } }) },
      { render: () => <div>old</div> },
      { render: () => null },
    );

    mount();

    const fallback = document.querySelector('[data-cy="resource-plugin-fallback"]') as HTMLElement;
    const region = document.querySelector('[data-cy="resource-manager-region"]') as HTMLElement;
    expect(region).toContainElement(section('plugin:test:c0') as HTMLElement);
    expect(within(fallback).getByText('old')).toBeInTheDocument();
    expect(within(region).queryByText('old')).toBeNull();
    // The body that renders nothing leaves no element behind.
    expect(fallback.children).toHaveLength(1);
    expect(document.querySelector('[data-cy^="resource-card-"]')).toBeNull();
  });
});
