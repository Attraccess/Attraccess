import '@testing-library/jest-dom/vitest';
import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useGetLicenseInformation } from '@attraccess/react-query-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AttractapList } from './index';

import { failedQuery, retryingQuery } from '../../../test-utils/failedQuery';
const data = vi.hoisted(() => ({
  readers: [] as unknown[],
  toPair: [] as unknown[],
  openDeviceSettings: undefined as undefined | ((deviceId: string, justPaired?: boolean) => void),
  onPaired: undefined as undefined | ((readerId: number) => void),
  editor: vi.fn(),
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), licenseRefusal: vi.fn(() => false) },
  deleteReader: vi.fn(),
  deleteOptions: undefined as undefined | { onSuccess?: () => void; onError?: (error: unknown) => void },
  invalidateQueries: vi.fn(),
  activeConversion: null as unknown,
  readersFailure: undefined as object | undefined,
  /** Every module query the page sent, by hook name. */
  queried: vi.fn(),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useGetLicenseInformation: vi.fn(),
  useGetFirmwares: () => {
    data.queried('firmwares');
    return { data: [] };
  },
  useGetReaders: () => {
    data.queried('readers');
    return data.readersFailure ?? { data: data.readers, error: null };
  },
  useGetReadersToPair: () => {
    data.queried('readersToPair');
    return { data: data.toPair };
  },
  useGetActiveSecureConversion: () => {
    data.queried('activeConversion');
    return { data: { conversion: data.activeConversion } };
  },
  useDeleteReader: (_key: unknown, options: typeof data.deleteOptions) => {
    data.deleteOptions = options;
    return { mutateAsync: data.deleteReader };
  },
  UseGetReadersKeyFn: () => ['readers'],
  UseGetReadersToPairKeyFn: () => ['readers-to-pair'],
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: data.invalidateQueries }) }));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (k: string) => k.split('.').pop() ?? k }),
    useDateTimeFormatter: () => () => '',
  }))()),
  ...(await (() => ({
    PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
    PageAction: () => null,
  }))()),
  ...(await (() => ({ AlertStatusIcon: () => null }))()),
  ...(await (() => ({ EmptyState: () => <div data-testid="empty-state" /> }))()),
}));
vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
}));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => data.toast }));
vi.mock('../../../components/licenseRefusal/ModuleNotLicensedPage', () => ({
  ModuleNotLicensedPage: ({ refusal, title }: { refusal: { code: string; modules: string[] }; title?: string }) => (
    <div data-testid="not-licensed">
      {title}: {refusal.code} {refusal.modules.join()}
    </div>
  ),
}));

vi.mock('../HardwareSetup', () => ({
  AttractapHardwareSetup: ({
    children,
    openDeviceSettings,
  }: {
    children: (fn: () => void) => React.ReactNode;
    openDeviceSettings: (deviceId: string, justPaired?: boolean) => void;
  }) => {
    data.openDeviceSettings = openDeviceSettings;
    return <div data-testid="hardware-setup">{children(vi.fn())}</div>;
  },
}));
vi.mock('../HardwareSetup/WebSerialConsole', () => ({ WebSerialConsole: () => null }));
vi.mock('../AttractapEditor/AttractapEditor', () => ({
  AttractapEditor: (props: { readerId?: number; isOpen: boolean }) => {
    data.editor(props);
    return null;
  },
}));
vi.mock('../pairing/ReadersToPair', () => ({
  ReadersToPair: ({ onPaired, readers }: { onPaired: (readerId: number) => void; readers: { name: string }[] }) => {
    data.onPaired = onPaired;
    return (
      <ul data-testid="to-pair">
        {readers.map((r) => (
          <li key={r.name}>{r.name}</li>
        ))}
      </ul>
    );
  },
}));
vi.mock('../../../hooks/useNow', () => ({ useNow: () => new Date() }));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => true }) }));

function mockLicense(modules: string[] | undefined, valid = true) {
  vi.mocked(useGetLicenseInformation).mockReturnValue({
    data: modules !== undefined ? { valid, modules } : undefined,
    isPending: modules === undefined,
  } as ReturnType<typeof useGetLicenseInformation>);
}

describe('AttractapList license gate', () => {
  beforeEach(() => data.queried.mockClear());

  it('explains a missing attractap module under the page title and sends no reader request', () => {
    mockLicense([]);
    render(<AttractapList />);
    expect(screen.getByTestId('not-licensed')).toHaveTextContent('title: LICENSE_MODULE_MISSING attractap');
    expect(data.queried).not.toHaveBeenCalled();
    // Neither the hardware setup nor the serial console starts.
    expect(screen.queryByTestId('hardware-setup')).toBeNull();
  });

  it('explains an invalid license the same way, even if it still lists attractap', () => {
    mockLicense(['attractap'], false);
    render(<AttractapList />);
    expect(screen.getByTestId('not-licensed')).toHaveTextContent('LICENSE_NOT_VALID');
    expect(data.queried).not.toHaveBeenCalled();
  });

  it('renders the page and polls when attractap is licensed', () => {
    mockLicense(['attractap']);
    render(<AttractapList />);
    expect(screen.getByTestId('hardware-setup')).toBeInTheDocument();
    expect(screen.queryByTestId('not-licensed')).toBeNull();
    expect(data.queried).toHaveBeenCalledWith('readers');
    expect(data.queried).toHaveBeenCalledWith('readersToPair');
  });

  it('renders nothing and sends no request while the license is loading', () => {
    mockLicense(undefined);
    const { container } = render(<AttractapList />);
    expect(container).toBeEmptyDOMElement();
    expect(data.queried).not.toHaveBeenCalled();
  });
});

describe('AttractapList pairing', () => {
  const reader = (id: number, name: string, pairingState: string) => ({
    id,
    name,
    pairingState,
    lastConnection: new Date().toISOString(),
    firmware: { name: 'attractap', variant: 'touch', version: '1.0.0' },
  });

  it('lists only paired readers in the tables; the others wait in the Not paired card', () => {
    mockLicense(['attractap']);
    data.readers = [reader(1, 'Paired door', 'paired')];
    data.toPair = [reader(2, 'New lathe', 'revoked'), reader(3, 'Old', 'revoked')];
    render(<AttractapList />);
    expect(screen.getByText('Paired door')).toBeInTheDocument();
    // They are listed in the pairing card, and the reader tables never show them, even if a stale
    // response still carried one.
    expect(screen.getByTestId('to-pair')).toHaveTextContent('New lathe');
    expect(screen.getByTestId('to-pair')).toHaveTextContent('Old');
    expect(screen.queryAllByText('New lathe')).toHaveLength(1);
    data.readers = [reader(1, 'Paired door', 'paired'), reader(5, 'Leaked', 'revoked')];
    data.toPair = [];
    render(<AttractapList />);
    expect(screen.queryByText('Leaked')).toBeNull();
  });

  it('shows the secured and lab-key chips and the step of the running conversion', () => {
    mockLicense(['attractap']);
    data.readers = [
      { ...reader(1, 'Secured door', 'paired'), secured: true, firmwareProfile: 'secure' },
      { ...reader(2, 'Lab reader', 'paired'), secured: false, firmwareProfile: 'secure-lab' },
      { ...reader(3, 'Converting', 'paired'), secured: false, firmwareProfile: 'plain' },
    ];
    data.toPair = [];
    data.activeConversion = { readerId: 3, state: 'transferring' };
    render(<AttractapList />);
    expect(document.querySelector('[data-cy="attractap-secured-chip-1"]')).not.toBeNull();
    expect(document.querySelector('[data-cy="attractap-lab-key-chip-2"]')).not.toBeNull();
    expect(document.querySelector('[data-cy="attractap-secured-chip-2"]')).toBeNull();
    expect(document.querySelector('[data-cy="secure-conversion-state-transferring"]')).not.toBeNull();
    data.activeConversion = null;
  });

  it('shows a dash instead of an empty type for a reader that has not reported its firmware yet', () => {
    mockLicense(['attractap']);
    data.readers = [{ ...reader(1, 'Just paired', 'paired'), firmware: { name: '', variant: '', version: '' } }];
    render(<AttractapList />);
    expect(screen.getByText('Just paired')).toBeInTheDocument();
    expect(screen.queryByText('()')).toBeNull();
    expect(screen.getByText('–')).toBeInTheDocument();
  });

  describe('empty list', () => {
    beforeEach(() => {
      mockLicense(['attractap']);
      data.toPair = [];
    });

    it('says once where readers come from when no reader is paired (e.g. right after the upgrade)', () => {
      data.readers = [];
      render(<AttractapList />);
      expect(screen.getAllByText('emptyHint')).toHaveLength(1);
    });

    it('drops the hint as soon as one reader is paired', () => {
      data.readers = [reader(1, 'Paired door', 'paired')];
      render(<AttractapList />);
      expect(screen.queryByText('emptyHint')).toBeNull();
    });
  });

  it('labels a BLE Bridge as a Bluetooth bridge', () => {
    mockLicense(['attractap']);
    data.toPair = [];
    const bridge = reader(1, 'Hall bridge', 'paired');
    data.readers = [
      { ...bridge, firmware: { ...bridge.firmware, name: 'attractap_bridge', capabilities: { nfc: false } } },
      { ...reader(2, 'Door', 'paired'), firmware: { ...bridge.firmware, capabilities: { nfc: true } } },
      reader(3, 'Old door', 'paired'),
    ];
    render(<AttractapList />);
    expect(screen.getAllByText('bleBridge')).toHaveLength(1);
    expect(screen.getByText('Hall bridge').closest('td')).toHaveTextContent('bleBridge');
  });

  describe('opening the settings', () => {
    beforeEach(() => {
      mockLicense(['attractap']);
      data.toPair = [];
      data.editor.mockClear();
      Object.values(data.toast).forEach((fn) => fn.mockClear());
    });
    const editorOpenFor = (readerId: number) =>
      expect(data.editor).toHaveBeenLastCalledWith(expect.objectContaining({ readerId, isOpen: true }));

    it('opens the settings of a reader the web flasher just paired, although the list does not know it yet', () => {
      // The old record is still listed as not paired, and the new reader is not listed at all.
      data.readers = [];
      data.toPair = [reader(2, 'Removed reader', 'revoked')];
      render(<AttractapList />);
      act(() => data.openDeviceSettings?.('2', true));
      editorOpenFor(2);
      act(() => data.openDeviceSettings?.('42', true));
      editorOpenFor(42);
      expect(data.toast.info).not.toHaveBeenCalled();
    });

    it('asks to pair first when the settings of a reader that is not paired are opened', () => {
      data.readers = [];
      data.toPair = [reader(2, 'Removed reader', 'revoked')];
      render(<AttractapList />);
      act(() => data.openDeviceSettings?.('2'));
      expect(data.toast.info).toHaveBeenCalledWith({ title: 'pairFirst' });
      expect(data.editor).toHaveBeenLastCalledWith(expect.objectContaining({ isOpen: false }));
    });

    it('opens the settings of a reader paired from the Not paired card without a second toast', () => {
      data.readers = [];
      render(<AttractapList />);
      act(() => data.onPaired?.(9));
      editorOpenFor(9);
      expect(data.toast.success).not.toHaveBeenCalled();
    });
  });
});

describe('AttractapList row actions', () => {
  beforeEach(() => {
    mockLicense(['attractap']);
    data.toPair = [];
    data.readers = [
      {
        id: 7,
        name: 'Door',
        pairingState: 'paired',
        lastConnection: new Date().toISOString(),
        firmware: { name: 'attractap', variant: 'touch', version: '1.0.0' },
      },
    ];
    data.editor.mockClear();
    data.deleteReader.mockReset().mockResolvedValue(undefined);
    data.invalidateQueries.mockClear();
  });

  const openMenu = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Door' }));
    return screen.getByRole('menu');
  };

  it('offers edit, diagnostics and delete', async () => {
    render(<AttractapList />);
    const menu = await openMenu();
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['editReader', 'diagnostics', 'deleteReader']);
    expect(within(menu).getByRole('menuitem', { name: 'diagnostics' })).toHaveAttribute(
      'href',
      '/attractap/readers/7/diagnostics',
    );
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'editReader' }));
    expect(data.editor).toHaveBeenLastCalledWith(expect.objectContaining({ readerId: 7, isOpen: true }));
  });

  it('deletes a reader after confirmation and refreshes both reader lists', async () => {
    render(<AttractapList />);
    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'deleteReader' }));
    expect(data.deleteReader).not.toHaveBeenCalled();
    await userEvent.click(document.querySelector('[data-cy="attractap-list-delete-reader-confirm-7"]') as HTMLElement);
    expect(data.deleteReader).toHaveBeenCalledWith({ path: { readerId: 7 } });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

    act(() => data.deleteOptions?.onSuccess?.());
    expect(data.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['readers'] });
    expect(data.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['readers-to-pair'] });
    act(() => data.deleteOptions?.onError?.(new Error('Gone')));
    expect(data.toast.error).toHaveBeenCalledWith({ title: 'deleteReader', description: 'Gone' });
  });
});

describe('AttractapList load failure', () => {
  beforeEach(() => {
    data.readersFailure = undefined;
    data.toast.error.mockClear();
    data.toast.licenseRefusal.mockClear();
    mockLicense(['attractap']);
  });

  it('shows the error with a retry in both tables, without a toast', async () => {
    const failure = failedQuery();
    data.readersFailure = failure;
    render(<AttractapList />);
    expect(screen.getAllByText('fetchReaders')).toHaveLength(2);
    expect(screen.queryByTestId('empty-state')).toBeNull();
    await userEvent.click(screen.getAllByRole('button', { name: 'Retry' })[0]);
    expect(failure.refetch).toHaveBeenCalled();
    expect(data.toast.error).not.toHaveBeenCalled();
    // A license refusal is still explained in a toast.
    expect(data.toast.licenseRefusal).toHaveBeenCalledWith(failure.error);
  });

  it('keeps the error in both tables while a poll fetches again', () => {
    data.readersFailure = failedQuery();
    const view = render(<AttractapList />);
    data.readersFailure = retryingQuery();
    view.rerender(<AttractapList />);
    expect(screen.getAllByText('fetchReaders')).toHaveLength(2);
    for (const retry of screen.getAllByRole('button', { name: 'Retry' }))
      expect(retry).toHaveAttribute('data-pending', 'true');
  });

  it('warns once when a refresh of an empty list failed', () => {
    data.readersFailure = failedQuery({ data: [] });
    render(<AttractapList />);
    expect(screen.getAllByText('refreshError')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent('refreshError');
    expect(screen.queryByText('fetchReaders')).toBeNull();
  });
});
