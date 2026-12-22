import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { DEVELOPMENT_LICENSE_BANNER_HEIGHT, DEVELOPMENT_LICENSE_POLL_MS, DevelopmentLicenseBanner } from './index';

const hoisted = vi.hoisted(() => ({
  result: {} as { data?: { name: string; status: string; developmentLicense: boolean }; isError?: boolean },
  options: undefined as Record<string, unknown> | undefined,
}));

vi.mock('@attraccess/react-query-client', () => ({
  useInfo: (_clientOptions: unknown, _key: unknown, options: Record<string, unknown>) => {
    hoisted.options = options;
    return hoisted.result;
  },
}));

const info = (developmentLicense: boolean) => ({ data: { name: 'Attraccess API', status: 'ok', developmentLicense } });

describe('DevelopmentLicenseBanner', () => {
  beforeEach(() => {
    hoisted.result = {};
  });
  afterEach(() => {
    cleanup();
    useTranslationState.getState().setLanguage('en');
  });

  it('warns everyone that the instance runs on a development license', () => {
    hoisted.result = info(true);
    render(<DevelopmentLicenseBanner />);

    const banner = screen.getByRole('alert');
    expect(banner).toHaveAttribute('data-cy', 'development-license-banner');
    expect(banner).toHaveTextContent('Development license: not valid for production use');
    expect(banner).toHaveTextContent('must not be used in production');
  });

  it('says so in German too', () => {
    useTranslationState.getState().setLanguage('de');
    hoisted.result = info(true);
    render(<DevelopmentLicenseBanner />);

    expect(screen.getByRole('alert')).toHaveTextContent('Entwicklungslizenz: nicht für den Produktivbetrieb gültig');
  });

  it('cannot be dismissed: it has no button at all', () => {
    hoisted.result = info(true);
    render(<DevelopmentLicenseBanner />);

    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    ['the API reports no development license', info(false)],
    ['the answer is still loading', {}],
    ['the API could not be reached before any answer', { isError: true }],
  ])('shows nothing while %s', (_case, result) => {
    hoisted.result = result;
    const { container } = render(<DevelopmentLicenseBanner />);

    expect(container).toBeEmptyDOMElement();
  });

  it('keeps showing after a failed refetch, until the API says the development license is gone', () => {
    hoisted.result = { ...info(true), isError: true };
    render(<DevelopmentLicenseBanner />);

    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('asks again every minute and on focus, so it follows a license that is added, removed or expires', () => {
    render(<DevelopmentLicenseBanner />);

    expect(hoisted.options).toMatchObject({
      refetchInterval: DEVELOPMENT_LICENSE_POLL_MS,
      refetchOnWindowFocus: true,
      retry: false,
    });
    expect(DEVELOPMENT_LICENSE_POLL_MS).toBe(60_000);
  });

  it('publishes its height while shown, so full-screen layouts make room for it, and takes it back', () => {
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(69);
    let resized: (() => void) | undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    hoisted.result = info(true);
    const { rerender } = render(<DevelopmentLicenseBanner />);
    expect(document.documentElement.style.getPropertyValue(DEVELOPMENT_LICENSE_BANNER_HEIGHT)).toBe('69px');

    // The text wraps on a narrow screen: the observer publishes the new height.
    height.mockReturnValue(133);
    resized?.();
    expect(document.documentElement.style.getPropertyValue(DEVELOPMENT_LICENSE_BANNER_HEIGHT)).toBe('133px');

    hoisted.result = info(false);
    rerender(<DevelopmentLicenseBanner />);
    expect(document.documentElement.style.getPropertyValue(DEVELOPMENT_LICENSE_BANNER_HEIGHT)).toBe('');
    vi.unstubAllGlobals();
    height.mockRestore();
  });
});
