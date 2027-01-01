// @vitest-environment jsdom
// Print in the slicer: a session first when the person has none, then the last check and the start.
import { useState } from 'react';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { PluginSessionStartProvider } from '@attraccess/plugins-frontend-sdk';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchFiles, PrintersApiError, startPrint, type MachineView } from '../api';
import { stubLayout } from '../slicer.test-utils';
import { machineView, mount, printerFile } from '../test-utils';
import { SlicerPrintDialog } from './SlicerPrintDialog';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  fetchFiles: vi.fn(),
  startPrint: vi.fn(),
}));

const FILE = {
  ...printerFile,
  id: 9,
  plates: [{ ...printerFile.plates[0], nozzle: 0.6, plateType: 'High Temp Plate' as const }],
};
const ready: MachineView = { ...machineView, state: 'idle', nozzleDiameter: 0.4 };
const without: MachineView = { ...ready, rights: { ...ready.rights, hasSession: false, start: false } };
const calls = { onStarted: vi.fn(), onOutdated: vi.fn(), onClose: vi.fn() };

beforeEach(() => {
  vi.resetAllMocks();
  stubLayout();
  vi.mocked(fetchFiles).mockResolvedValue([FILE]);
  vi.mocked(startPrint).mockResolvedValue(undefined as never);
});
afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
});

/** The page around the dialog: it reads the printer anew when it is told to. */
function Page({ before, isShown = true }: { before: MachineView; isShown?: boolean }) {
  const [view, setView] = useState(before);
  return (
    <SlicerPrintDialog
      resourceId={2}
      view={view}
      fileId={9}
      isShown={isShown}
      fileName="bracket"
      onViewChanged={async () => setView(ready)}
      {...calls}
    />
  );
}
const button = (name: string) => screen.findByRole<HTMLButtonElement>('button', { name });
const confirmBed = async () => fireEvent.click(await screen.findByRole('checkbox'));

describe('with a session', () => {
  it('starts the sliced file once the bed is confirmed', async () => {
    mount(<Page before={ready} />);
    expect(await screen.findByText(/High Temp/, { selector: 'p' })).toBeTruthy();
    // The printer says that it has another nozzle.
    expect(document.querySelector('[data-cy=printers-other-nozzle]')?.textContent).toMatch(/0\.6.*0\.4/);
    expect(screen.queryByText('Check and print')).toBeNull();
    expect((await button('Start print')).disabled).toBe(true);
    await confirmBed();
    fireEvent.click(await button('Start print'));
    await waitFor(() => expect(calls.onStarted).toHaveBeenCalledTimes(1));
    expect(startPrint).toHaveBeenCalledWith(3, expect.objectContaining({ fileId: 9, plate: 1, bedConfirmed: true }));
  });

  it('says why the printer refused and lets the person try again', async () => {
    vi.mocked(startPrint).mockRejectedValue(new PrintersApiError('The file path is not supported.', 409));
    mount(<Page before={ready} />);
    await confirmBed();
    fireEvent.click(await button('Start print'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The file path is not supported.');
    // Below what scrolls, so it is seen on a phone too.
    expect(alert.closest('.modal__body')).toBeNull();
    expect(document.querySelector('.modal__body')).not.toBeNull();
    expect(calls.onStarted).not.toHaveBeenCalled();
    expect((await button('Start print')).disabled).toBe(false);
  });

  it('leads to the page that explains the refusal, in the language of the person', async () => {
    useTranslationState.setState({ language: 'de' });
    const text = { en: 'The printer refused.', de: 'Der Drucker hat abgelehnt.' };
    const help = { en: 'https://wiki.example/en', de: 'https://wiki.example/de' };
    vi.mocked(startPrint).mockRejectedValue(new PrintersApiError(text.en, 409, 'refused', undefined, text, help));
    mount(<Page before={ready} />);
    await confirmBed();
    fireEvent.click(await button('Druck starten'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(text.de);
    expect(alert.querySelector('a')?.getAttribute('href')).toBe(help.de);
  });

  it('does not offer a result that is outdated or gone', async () => {
    vi.mocked(fetchFiles).mockResolvedValue([{ ...FILE, outdated: 'printer' as never }]);
    mount(<Page before={ready} />);
    expect(await screen.findByText('The sliced result was deleted. Slice again.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start print' })).toBeNull();
    fireEvent.click(await button('Cancel'));
    expect(calls.onOutdated).toHaveBeenCalledWith(null);
  });
});

it('says so when the page does not show this result any more, and starts nothing', async () => {
  let moveOn: () => void = () => undefined;
  const Changing = () => {
    const [isShown, setShown] = useState(true);
    moveOn = () => setShown(false);
    return <Page before={ready} isShown={isShown} />;
  };
  mount(<Changing />);
  await confirmBed();
  act(() => moveOn());
  expect(await screen.findByText('The sliced result was deleted. Slice again.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Start print' })).toBeNull();
  fireEvent.click(await button('Cancel'));
  expect(calls.onOutdated).toHaveBeenCalledWith(null);
  expect(calls.onClose).toHaveBeenCalled();
});

describe('without a session', () => {
  const withHost = () =>
    mount(
      <PluginSessionStartProvider
        component={({ resourceId, onSession }) => <button onClick={onSession}>Session on {resourceId}</button>}
      >
        <Page before={without} />
      </PluginSessionStartProvider>,
    );

  it('starts one with what the host offers and goes on to the check', async () => {
    withHost();
    expect(screen.queryByRole('button', { name: 'Start print' })).toBeNull();
    expect((await screen.findByText('Start session')).closest('li')?.getAttribute('aria-current')).toBe('step');
    fireEvent.click(await button('Session on 2'));
    await confirmBed();
    expect(screen.getByText('Your session is running. It keeps running if you do not start a print.')).toBeTruthy();
    expect(startPrint).not.toHaveBeenCalled();
    fireEvent.click(await button('Start print'));
    await waitFor(() => expect(calls.onStarted).toHaveBeenCalled());
  });

  it('asks for none when the result is gone by then', async () => {
    vi.mocked(fetchFiles).mockResolvedValue([]);
    withHost();
    expect(await screen.findByText('The sliced result was deleted. Slice again.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Session on 2' })).toBeNull();
  });

  it('starts nothing when it is cancelled', async () => {
    withHost();
    fireEvent.click(await button('Cancel'));
    expect(calls.onClose).toHaveBeenCalled();
    expect(startPrint).not.toHaveBeenCalled();
  });

  it('leads to the resource in a host that starts no sessions for plugins', async () => {
    const { router } = mount(<Page before={without} />);
    fireEvent.click(await button('Open resource'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/resources/2'));
    expect(router.state.location.search).toBe('?print=2&printFile=9');
  });
});
