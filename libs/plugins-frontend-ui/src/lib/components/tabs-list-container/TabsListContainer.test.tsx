import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Tab, TabList, Tabs } from '@heroui/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTranslationState } from '../../i18n';
import { TabsListContainer } from './TabsListContainer';

class ResizeObserverStub {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  useTranslationState.setState({ language: 'en', explicitLanguage: undefined });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderTabs = (orientation: 'horizontal' | 'vertical' = 'horizontal') =>
  render(
    <Tabs aria-label="Demo" orientation={orientation}>
      <TabsListContainer>
        <TabList>
          <Tab id="a">A</Tab>
          <Tab id="b">B</Tab>
        </TabList>
      </TabsListContainer>
    </Tabs>,
  );

// Guards a HeroUI upgrade: the scroll buttons are labelled by HeroUI itself, and this wrapper has to keep up.
it('keeps the English labels in English', () => {
  renderTabs();
  expect(screen.getByLabelText('Scroll tabs left', { selector: 'button' })).toBeInTheDocument();
  expect(screen.getByLabelText('Scroll tabs right', { selector: 'button' })).toBeInTheDocument();
});

it('labels the scroll buttons in German', () => {
  useTranslationState.setState({ language: 'de', explicitLanguage: 'de' });
  renderTabs();
  expect(screen.getByLabelText('Tabs nach links scrollen', { selector: 'button' })).toBeInTheDocument();
  expect(screen.getByLabelText('Tabs nach rechts scrollen', { selector: 'button' })).toBeInTheDocument();
  expect(screen.queryByLabelText(/Scroll tabs/)).toBeNull();
});

it('labels the vertical scroll buttons in German', () => {
  useTranslationState.setState({ language: 'de', explicitLanguage: 'de' });
  renderTabs('vertical');
  expect(screen.getByLabelText('Tabs nach oben scrollen', { selector: 'button' })).toBeInTheDocument();
  expect(screen.getByLabelText('Tabs nach unten scrollen', { selector: 'button' })).toBeInTheDocument();
});

it('follows a change of the language', async () => {
  renderTabs();
  await act(async () => useTranslationState.setState({ language: 'de', explicitLanguage: 'de' }));
  expect(screen.getByLabelText('Tabs nach links scrollen', { selector: 'button' })).toBeInTheDocument();
  await act(async () => useTranslationState.setState({ language: 'en', explicitLanguage: 'en' }));
  expect(screen.getByLabelText('Scroll tabs left', { selector: 'button' })).toBeInTheDocument();
});
