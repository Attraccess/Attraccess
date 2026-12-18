import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { PageHeader, PageHeaderAccessoryProvider, PageHeaderTitleProvider, usePublishedPageTitle } from './index';

vi.mock('../../i18n', () => ({
  useTranslations: () => ({ t: (key: string) => (key === 'back' ? 'Go back' : key), language: 'en' }),
}));

function HostBar() {
  const page = usePublishedPageTitle();
  return (
    <div data-testid="bar">
      {page ? page.title : 'fallback'}
      {page?.onBack && (
        <button type="button" onClick={page.onBack}>
          Host back
        </button>
      )}
    </div>
  );
}

function renderHosted(ui: React.ReactElement) {
  return render(
    <MemoryRouter initialEntries={['/current']}>
      <PageHeaderTitleProvider>
        <HostBar />
        <Routes>
          <Route path="/current" element={ui} />
          <Route path="/previous" element={<p>Previous page</p>} />
        </Routes>
      </PageHeaderTitleProvider>
    </MemoryRouter>,
  );
}

const bar = () => screen.getByTestId('bar');
const heading = (name: string) => screen.getByRole('heading', { level: 1, name });
const header = (name: string) => heading(name).closest('.justify-between') as HTMLElement;

describe('PageHeader title in a host bar', () => {
  it('publishes the first header in document order and keeps its heading for screen readers only below md', () => {
    renderHosted(
      <>
        <PageHeader title="Page" subtitle="About this page" />
        <PageHeader title="Section" />
      </>,
    );

    expect(bar()).toHaveTextContent('Page');
    expect(heading('Page')).toHaveClass('max-md:sr-only');
    expect(heading('Section')).not.toHaveClass('max-md:sr-only');
    expect(screen.getByText('About this page')).not.toHaveClass('max-md:sr-only');
  });

  it('moves ownership to a header that appears earlier, and back when it goes', async () => {
    const user = userEvent.setup();
    function Page() {
      const [showIntro, setShowIntro] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setShowIntro((shown) => !shown)}>
            Toggle
          </button>
          {showIntro && <PageHeader title="Intro" />}
          <PageHeader title="Page" />
        </>
      );
    }
    renderHosted(<Page />);

    await user.click(screen.getByRole('button', { name: 'Toggle' }));
    expect(bar()).toHaveTextContent('Intro');
    expect(heading('Page')).not.toHaveClass('max-md:sr-only');

    await user.click(screen.getByRole('button', { name: 'Toggle' }));
    expect(bar()).toHaveTextContent('Page');
    expect(heading('Page')).toHaveClass('max-md:sr-only');
  });

  it('follows a title that changes, including a node', async () => {
    const user = userEvent.setup();
    function Page() {
      const [name, setName] = useState('Loading');
      return (
        <>
          <PageHeader title={<span>{name}</span>} />
          <button type="button" onClick={() => setName('Laser cutter')}>
            Load
          </button>
        </>
      );
    }
    renderHosted(<Page />);

    await user.click(screen.getByRole('button', { name: 'Load' }));

    expect(bar()).toHaveTextContent('Laser cutter');
  });

  it('publishes the back action and hides its own back button below md', async () => {
    const user = userEvent.setup();
    renderHosted(<PageHeader title="Details" backTo="/previous" />);

    expect(screen.getByRole('button', { name: 'Go back' })).toHaveClass('max-md:hidden');
    await user.click(screen.getByRole('button', { name: 'Host back' }));

    expect(screen.getByText('Previous page')).toBeInTheDocument();
    expect(bar()).toHaveTextContent('fallback');
  });

  it('calls the latest onBack', async () => {
    const user = userEvent.setup();
    const calls: number[] = [];
    function Page() {
      const [count, setCount] = useState(0);
      return (
        <>
          <PageHeader title="Wizard" onBack={() => calls.push(count)} />
          <button type="button" onClick={() => setCount(1)}>
            Next step
          </button>
        </>
      );
    }
    renderHosted(<Page />);

    await user.click(screen.getByRole('button', { name: 'Next step' }));
    await user.click(screen.getByRole('button', { name: 'Host back' }));

    expect(calls).toEqual([1]);
  });

  it('leaves no margin below a header that has nothing left to show', () => {
    renderHosted(
      <>
        <PageHeader title="Only a title" />
        <PageHeader title="Section" />
      </>,
    );

    expect(header('Only a title')).toHaveClass('max-md:mb-0');
    expect(header('Section')).not.toHaveClass('max-md:mb-0');
  });

  it('keeps the margin and the actions of a header with content', () => {
    renderHosted(<PageHeader title="Page" actions={[{ key: 'add', label: 'Add', onPress: vi.fn() }]} />);

    expect(header('Page')).not.toHaveClass('max-md:mb-0');
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
  });

  it('keeps the margin only when the host accessory actually renders something', () => {
    renderHosted(
      <PageHeaderAccessoryProvider accessory={() => <button type="button">Pin</button>}>
        <PageHeader title="Page" />
      </PageHeaderAccessoryProvider>,
    );

    expect(header('Page').querySelector('[data-page-header-actions]')).toHaveTextContent('Pin');
    expect(header('Page')).toHaveClass('max-md:has-[[data-page-header-actions]:not(:empty)]:mb-4');
  });

  it('never takes the title from a header inside a drawer or modal', () => {
    renderHosted(
      <div role="dialog" aria-label="Drawer">
        <PageHeader title="In a drawer" backTo="/previous" />
      </div>,
    );

    expect(bar()).toHaveTextContent('fallback');
    expect(heading('In a drawer')).not.toHaveClass('max-md:sr-only');
  });

  it('takes a header without any content out of the layout flow below md', () => {
    renderHosted(<PageHeader title="Only a title" />);

    // A parent with a flex gap would otherwise keep that gap above the content.
    expect(header('Only a title')).toHaveClass('max-md:not-has-[[data-page-header-actions]:not(:empty)]:sr-only');
  });

  it('adds no row gap above actions that stand alone below md', () => {
    renderHosted(
      <>
        <PageHeader title="Page" actions={[{ key: 'add', label: 'Add', onPress: vi.fn() }]} />
        <PageHeader title="Section" actions={[{ key: 'more', label: 'More', onPress: vi.fn() }]} />
      </>,
    );

    expect(header('Page')).toHaveClass('max-md:gap-y-0');
    expect(header('Section')).not.toHaveClass('max-md:gap-y-0');
  });

  it('renders as before without a provider', () => {
    render(
      <MemoryRouter>
        <PageHeader title="Plain" backTo="/previous" />
      </MemoryRouter>,
    );

    expect(heading('Plain').className).not.toContain('max-md');
    expect(screen.getByRole('button', { name: 'Go back' }).className).not.toContain('max-md');
    expect(header('Plain').className).not.toContain('max-md');
  });
});
