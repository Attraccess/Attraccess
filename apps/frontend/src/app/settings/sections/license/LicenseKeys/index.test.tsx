import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { addLicenseKey, LicenseKeyDto, listLicenseKeys, removeLicenseKey } from '@attraccess/react-query-client';
import { COMMUNITY_LICENSE_KEY } from '../../../../../components/CommunityLicenseButton';
import { LicenseKeys } from '.';
import en from './en.json';
import de from './de.json';

// The real hooks against faked requests, so refetching after a change is covered too.
vi.mock('@attraccess/react-query-client', async () => {
  const { useMutation, useQuery } = await import('@tanstack/react-query');
  const listLicenseKeys = vi.fn();
  const addLicenseKey = vi.fn();
  const removeLicenseKey = vi.fn();
  return {
    listLicenseKeys,
    addLicenseKey,
    removeLicenseKey,
    useListLicenseKeys: () => useQuery({ queryKey: ['license-keys'], queryFn: () => listLicenseKeys() }),
    useAddLicenseKey: (_key: unknown, options: object) =>
      useMutation({ mutationFn: (request: unknown) => addLicenseKey(request), ...options }),
    useRemoveLicenseKey: (_key: unknown, options: object) =>
      useMutation({ mutationFn: (request: unknown) => removeLicenseKey(request), ...options }),
    UseListLicenseKeysKeyFn: () => ['license-keys'],
    UseGetLicenseInformationKeyFn: () => ['license-information'],
    UseListLicenseModulesKeyFn: () => ['license-modules'],
    UseGetSystemSettingsKeyFn: () => ['settings'],
  };
});
const { toast } = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../../components/toastProvider', () => ({ useToastMessage: () => toast }));

const community: LicenseKeyDto = {
  id: 'aaaaaaaaaaaa',
  kind: 'nonProfit',
  source: 'manual',
  valid: true,
  modules: ['attractap', 'sso'],
  usageLimits: { users: null, resources: null },
};
const reservations: LicenseKeyDto = {
  id: 'bbbbbbbbbbbb',
  kind: 'commercial',
  source: 'manual',
  valid: true,
  modules: ['reservations'],
  usageLimits: { users: 25 },
  expiresAt: '2100-01-01T00:00:00.000Z',
};
const expired: LicenseKeyDto = {
  id: 'cccccccccccc',
  kind: 'commercial',
  source: 'manual',
  valid: false,
  reason: 'Expired',
  modules: [],
  usageLimits: {},
};

const apiError = (body: object) => Object.assign(new Error('request failed'), { body });

let stored: LicenseKeyDto[];
let invalidate: ReturnType<typeof vi.spyOn>;

let refetch: () => Promise<void>;
function renderKeys() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  refetch = () => queryClient.refetchQueries();
  invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <LicenseKeys />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const rowOf = (id: string) => screen.getByText(id).closest('tr') as HTMLElement;
const communityButton = () => screen.getByRole('button', { name: /use community/i });

describe('LicenseKeys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stored = [community, reservations, expired];
    vi.mocked(listLicenseKeys).mockImplementation(async () => [...stored] as never);
    vi.mocked(removeLicenseKey).mockImplementation(async (request) => {
      stored = stored.filter((key) => key.id !== (request as { path: { id: string } }).path.id);
      return undefined as never;
    });
  });
  afterEach(() => {
    cleanup();
    useTranslationState.getState().setLanguage('en');
  });

  it('keeps the load error while a retry runs, also when it fails again', async () => {
    let fail: () => void = () => undefined;
    vi.mocked(listLicenseKeys).mockImplementation(
      () => new Promise<never>((_resolve, reject) => (fail = () => reject(new Error('offline')))) as never,
    );
    renderKeys();
    fail();
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(listLicenseKeys).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: /Retry/ })).toHaveAttribute('data-pending', 'true');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fail();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).not.toHaveAttribute('data-pending'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('does not say that there are no keys after a failed refresh of an empty list', async () => {
    stored = [];
    renderKeys();
    await screen.findByText(en.empty);
    vi.mocked(listLicenseKeys).mockRejectedValueOnce(new Error('offline'));
    await act(() => refetch());
    expect(await screen.findByRole('alert')).toHaveTextContent(en.loadFailed);
    expect(screen.queryByText(en.empty)).not.toBeInTheDocument();
  });

  it('shows each key with its kind, modules, limits and state', async () => {
    renderKeys();
    await screen.findByText(community.id);

    expect(rowOf(community.id)).toHaveTextContent('Community / non-profit');
    expect(rowOf(community.id)).toHaveTextContent('Attractap, SSO');
    expect(rowOf(community.id)).toHaveTextContent('Users: unlimited');
    expect(rowOf(community.id)).toHaveTextContent('Valid');
    expect(rowOf(reservations.id)).toHaveTextContent('Commercial');
    expect(rowOf(reservations.id)).toHaveTextContent('Users: 25');
    // A limit the key does not set is not shown: the key says nothing about it.
    expect(rowOf(reservations.id)).not.toHaveTextContent('Resources');
    expect(rowOf(reservations.id)).toHaveTextContent(/Expires /);
    expect(rowOf(expired.id)).toHaveTextContent('Invalid');
    expect(rowOf(expired.id)).toHaveTextContent('Expired');
    expect(rowOf(expired.id)).not.toHaveTextContent('unlimited');
  });

  it('shows no limits for a key that sets none, rather than calling them unlimited', async () => {
    const moduleOnly: LicenseKeyDto = { ...reservations, id: 'eeeeeeeeeeee', modules: ['wago'], usageLimits: {} };
    stored = [moduleOnly];
    renderKeys();
    await screen.findByText(moduleOnly.id);

    expect(rowOf(moduleOnly.id)).toHaveTextContent('WAGO');
    expect(rowOf(moduleOnly.id)).not.toHaveTextContent('Users');
    expect(rowOf(moduleOnly.id)).not.toHaveTextContent('unlimited');
  });

  it('marks each key as manual or managed, and gives a managed key no way to remove it', async () => {
    const managed: LicenseKeyDto = { ...reservations, id: 'dddddddddddd', source: 'managed', licenseId: 'lid-1' };
    stored = [community, managed];
    renderKeys();
    await screen.findByText(managed.id);

    expect(rowOf(community.id)).toHaveTextContent('Manual');
    expect(rowOf(managed.id)).toHaveTextContent('Managed');
    expect(rowOf(managed.id)).toHaveTextContent('Managed by the license server');
    expect(within(rowOf(managed.id)).queryByRole('button', { name: /actions for/i })).toBeNull();
    expect(within(rowOf(community.id)).getByRole('button', { name: /actions for/i })).toBeInTheDocument();
  });

  it('shows a TEST key of `pnpm serve --license` as a development license that cannot be removed here', async () => {
    const development: LicenseKeyDto = {
      ...reservations,
      id: 'eeeeeeeeeeee',
      kind: 'development',
      source: 'development',
    };
    stored = [community, development];
    renderKeys();
    await screen.findByText(development.id);

    expect(rowOf(development.id)).toHaveTextContent('Development license');
    expect(rowOf(development.id)).toHaveTextContent(
      'Set by pnpm serve --license; remove it with pnpm dev:license --license=none. Only development builds accept it.',
    );
    expect(within(rowOf(development.id)).getByText('pnpm dev:license --license=none').tagName).toBe('CODE');
    // The command is code that does not wrap, never Markdown backticks shown as they are.
    expect(within(rowOf(development.id)).getByText('pnpm serve --license').tagName).toBe('CODE');
    expect(rowOf(development.id).textContent).not.toContain('`');
    expect(within(rowOf(development.id)).queryByRole('button', { name: /actions for/i })).toBeNull();
    expect(within(rowOf(community.id)).getByRole('button', { name: /actions for/i })).toBeInTheDocument();
  });

  it('calls a TEST key a development license in German too', async () => {
    useTranslationState.getState().setLanguage('de');
    stored = [{ ...reservations, id: 'eeeeeeeeeeee', kind: 'development', source: 'development' }];
    renderKeys();
    await screen.findByText('eeeeeeeeeeee');

    expect(rowOf('eeeeeeeeeeee')).toHaveTextContent('Entwicklungslizenz');
    expect(rowOf('eeeeeeeeeeee')).toHaveTextContent(
      'Mit pnpm serve --license hinterlegt; entfernen Sie den Schlüssel mit pnpm dev:license --license=none. Wird nur von ' +
        'Entwicklungs-Builds akzeptiert.',
    );
    expect(within(rowOf('eeeeeeeeeeee')).getByText('pnpm serve --license').tagName).toBe('CODE');
  });

  it('lists a key stored by hand and delivered by the license server as two rows', async () => {
    const managedTwin: LicenseKeyDto = { ...reservations, source: 'managed', licenseId: 'lid-1' };
    stored = [reservations, managedTwin];
    renderKeys();
    const rows = (await screen.findAllByText(reservations.id)).map((cell) => cell.closest('tr') as HTMLElement);

    expect(rows).toHaveLength(2);
    expect(rows[0]).not.toBe(rows[1]);
    expect(rows.map((row) => within(row).queryAllByRole('button', { name: /actions for/i }).length).sort()).toEqual([
      0, 1,
    ]);
  });

  it('shows the contract end day of a key in every time zone', async () => {
    const timeZone = process.env.TZ;
    // East of UTC, 23:59:59 UTC is already the next day.
    process.env.TZ = 'Europe/Berlin';
    try {
      useTranslationState.getState().setLanguage('de');
      stored = [{ ...reservations, expiresAt: '2099-12-31T23:59:59.000Z' }];
      renderKeys();
      await screen.findByText(reservations.id);

      expect(rowOf(reservations.id)).toHaveTextContent('31.12.2099');
      expect(rowOf(reservations.id)).not.toHaveTextContent('01.01.2100');
    } finally {
      if (timeZone === undefined) delete process.env.TZ;
      else process.env.TZ = timeZone;
    }
  });

  it('writes the expiry date in the app language and says only once that a key expired', async () => {
    useTranslationState.getState().setLanguage('de');
    stored = [{ ...expired, expiresAt: '2020-03-04T12:00:00.000Z' }];
    renderKeys();
    await screen.findByText(expired.id);

    expect(rowOf(expired.id)).toHaveTextContent('Abgelaufen am 04.03.2020');
    expect(within(rowOf(expired.id)).queryByText('Abgelaufen')).toBeNull();
  });

  it('lists the keys in the order they were added and sorts them by a column', async () => {
    renderKeys();
    await screen.findByText(community.id);
    const ids = () => screen.getAllByText(/^[a-c]{12}$/).map((element) => element.textContent);
    expect(ids()).toEqual([community.id, reservations.id, expired.id]);

    await userEvent.click(screen.getByRole('columnheader', { name: /status/i }));
    expect(ids()).toEqual([expired.id, community.id, reservations.id]);
  });

  it('removes a key only after confirming and refreshes the license', async () => {
    renderKeys();
    await screen.findByText(reservations.id);

    await userEvent.click(within(rowOf(reservations.id)).getByRole('button', { name: /actions for/i }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(removeLicenseKey).not.toHaveBeenCalled();
    // Several keys share a kind, so the question names the one it is about.
    expect(screen.getByRole('alertdialog')).toHaveTextContent(`Key: Commercial (${reservations.id})`);
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(screen.queryByText(reservations.id)).toBeNull());
    expect(removeLicenseKey).toHaveBeenCalledWith({ path: { id: reservations.id } });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['license-information'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['settings'] });
  });

  it('tells to keep a copy of a commercial key, but not of the community key', async () => {
    renderKeys();
    await screen.findByText(community.id);

    await userEvent.click(within(rowOf(reservations.id)).getByRole('button', { name: /actions for/i }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(en.remove.keepCopy);
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

    await userEvent.click(within(rowOf(community.id)).getByRole('button', { name: /actions for/i }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(en.remove.addCommunityAgain);
    expect(screen.getByRole('alertdialog')).not.toHaveTextContent(en.remove.keepCopy);
  });

  it('reports a failed removal and still refreshes the list, as the key may already be gone', async () => {
    vi.mocked(removeLicenseKey).mockRejectedValue(apiError({ message: 'No license key with this id is stored' }));
    renderKeys();
    await screen.findByText(reservations.id);
    vi.mocked(listLicenseKeys).mockClear();

    await userEvent.click(within(rowOf(reservations.id)).getByRole('button', { name: /actions for/i }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith({
        title: 'The license key could not be removed',
        description: 'No license key with this id is stored',
      }),
    );
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(listLicenseKeys).toHaveBeenCalled());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['license-information'] });
  });

  it('adds a pasted key through the dialog, which closes and forgets it', async () => {
    stored = [community];
    vi.mocked(addLicenseKey).mockImplementation(async () => {
      stored = [community, reservations];
      return reservations as never;
    });
    renderKeys();
    await screen.findByText(community.id);

    await userEvent.click(screen.getByRole('button', { name: 'Add license key' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Add' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('License key'), '  LCN.new  {Enter}');

    await screen.findByText(reservations.id);
    expect(addLicenseKey).toHaveBeenCalledWith({ body: { key: 'LCN.new' } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await userEvent.click(screen.getByRole('button', { name: 'Add license key' }));
    expect(within(screen.getByRole('dialog')).getByLabelText('License key')).toHaveValue('');
  });

  it.each([
    [{ code: 'LICENSE_KEY_INVALID', reason: 'Expired' }, 'This license key is not valid: Expired'],
    [{ code: 'LICENSE_KEY_DUPLICATE' }, 'This license key is already stored.'],
    [{ code: 'LICENSE_KEY_LIMIT_REACHED' }, 'No further license key can be stored. Remove one first.'],
    [{ message: 'Something else' }, 'Something else'],
  ])('keeps the dialog open and explains a rejected key (%o)', async (body, text) => {
    vi.mocked(addLicenseKey).mockRejectedValue(apiError(body));
    renderKeys();
    await screen.findByText(community.id);

    await userEvent.click(screen.getByRole('button', { name: 'Add license key' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('License key'), 'bad{Enter}');

    expect(await within(dialog).findByText(text)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('License key')).toHaveValue('bad');
    expect(within(dialog).getByRole('alert')).toHaveTextContent(text);
    expect(within(dialog).getByLabelText('License key')).toHaveFocus();
  });

  it('adds the community key after its confirmation, and offers it only while it is not stored', async () => {
    stored = [reservations];
    vi.mocked(addLicenseKey).mockImplementation(async () => {
      stored = [reservations, community];
      return community as never;
    });
    renderKeys();
    await screen.findByText(reservations.id);

    await userEvent.click(communityButton());
    await userEvent.click(screen.getByRole('button', { name: 'Yes, I qualify' }));

    await screen.findByText(community.id);
    expect(addLicenseKey).toHaveBeenCalledWith({ body: { key: COMMUNITY_LICENSE_KEY } });
    expect(communityButton()).toBeDisabled();
  });

  it('says that no key is stored, or that the list could not be loaded', async () => {
    stored = [];
    renderKeys();
    expect(await screen.findByText('No license key stored.')).toBeInTheDocument();
    expect(communityButton()).toBeEnabled();
    cleanup();

    vi.mocked(listLicenseKeys).mockRejectedValue(new Error('down'));
    renderKeys();
    expect(await screen.findByText('The license keys could not be loaded.')).toBeInTheDocument();
    expect(communityButton()).toBeDisabled();
  });

  it('has the same texts in English and German', () => {
    const paths = (value: object, prefix = ''): string[] =>
      Object.entries(value).flatMap(([key, child]) =>
        typeof child === 'object' ? paths(child as object, `${prefix}${key}.`) : [`${prefix}${key}`],
      );
    expect(paths(de)).toEqual(paths(en));
  });
});
