import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentationModal } from './DocumentationModal';
import { TestWrapper } from '../../../test-utils/wrappers';

const hoisted = vi.hoisted(() => ({
  resource: undefined as Record<string, unknown> | undefined,
  canEdit: false,
}));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({
      t: (key: string) => key,
      tExists: () => true,
    }),
  }))()),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useGetOneResourceById: () => ({
    data: hoisted.resource,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
  }),
}));

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: () => hoisted.canEdit }),
}));

// ponytail: fireEvent instead of userEvent — userEvent waits for HeroUI modal
// animations that never resolve in happy-dom, causing 20s timeouts.
const openModal = async () => {
  const { container } = render(
    <DocumentationModal resourceId={1}>
      {(onOpen) => (
        <button type="button" data-cy="open" onClick={onOpen}>
          open
        </button>
      )}
    </DocumentationModal>,
    { wrapper: TestWrapper },
  );
  fireEvent.click(container.querySelector('[data-cy="open"]') as HTMLButtonElement);
  await screen.findByRole('dialog');
};

beforeEach(() => {
  hoisted.canEdit = false;
  hoisted.resource = {
    id: 1,
    name: 'Lathe',
    documentationType: 'url',
    documentationUrl: 'https://example.test/manual',
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DocumentationModal', () => {
  it('renders the documentation URL inside an iframe', async () => {
    await openModal();

    const iframe = document.querySelector('iframe');
    expect(iframe).toBeInTheDocument();
    expect(iframe).toHaveAttribute('src', 'https://example.test/manual');
  });

  it('opens wide (not narrow) by default so websites are readable', async () => {
    await openModal();

    // The "lg" size only caps max-width, so a width-less iframe would collapse the
    // dialog. The fix forces a wide, viewport-bounded width on the dialog element.
    const dialog = document.querySelector('.modal__dialog');
    // Fills width on phones, grows to a fixed wide size from `sm` up, capped to the viewport.
    expect(dialog).toHaveClass('w-full');
    expect(dialog).toHaveClass('sm:w-[72rem]');
    expect(dialog).toHaveClass('max-w-[95vw]');
  });

  it('drops the forced width when switching to fullscreen', async () => {
    await openModal();

    fireEvent.click(document.querySelector('[data-cy="documentation-modal-fullscreen-button"]') as HTMLButtonElement);

    const dialog = document.querySelector('.modal__dialog');
    expect(dialog).not.toHaveClass('sm:w-[72rem]');
  });

  it('shows a message instead of a stored link that is not a web address', async () => {
    // eslint-disable-next-line no-script-url -- The kind of link that must be refused.
    hoisted.resource = { ...hoisted.resource, documentationUrl: 'javascript:void(0)' };
    hoisted.canEdit = true;
    await openModal();

    expect(screen.getByText('invalidLink')).toBeInTheDocument();
    expect(document.querySelector('iframe')).toBeNull();
    expect(screen.queryByRole('button', { name: 'actions.openInNewTab' })).toBeNull();
    expect(screen.getByRole('button', { name: 'actions.edit' })).toBeInTheDocument();
  });

  it.each([
    ['url', 'https://example.test/manual', 'https://example.test/manual'],
    // Switching to markdown keeps the stored link, which then no longer matters.
    ['markdown', 'ftp://example.test', '/resources/1/documentation'],
  ])('opens %s documentation in a new tab without access to this window', async (type, documentationUrl, target) => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    hoisted.resource = {
      ...hoisted.resource,
      documentationType: type,
      documentationMarkdown: '# Safety',
      documentationUrl,
    };
    await openModal();

    fireEvent.click(screen.getByRole('button', { name: 'actions.openInNewTab' }));
    expect(open).toHaveBeenCalledExactlyOnceWith(target, '_blank', 'noopener');
  });
});
