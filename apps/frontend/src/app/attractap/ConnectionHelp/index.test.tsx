// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectionHelp } from './ConnectionHelp';

const mocks = vi.hoisted(() => ({
  baseUrl: 'https://lab.example.test',
  testSite: vi.fn(),
  browser: vi.fn(),
  unlocked: undefined as (() => void) | undefined,
  send: vi.fn(),
  connection: { kind: null as string | null, closedAfterPairing: false, bluetoothLost: false },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<object>()),
  useGetCurrentVersion: () => ({ data: { version: '9.9.9' } }),
  useTestReaderSite: () => ({ mutateAsync: mocks.testSite }),
}));
vi.mock('../../../api', () => ({ getBaseUrl: () => mocks.baseUrl }));
vi.mock('../../../api/index', () => ({ getBaseUrl: () => mocks.baseUrl }));
vi.mock('./checkWebSocketInBrowser', () => ({ checkWebSocketInBrowser: mocks.browser }));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => mocks.toast }));
vi.mock('../HardwareSetup/useConfiguratorConnection', () => ({ useConfiguratorConnection: () => mocks.connection }));
vi.mock('../HardwareSetup/ConnectScreen', () => ({ ConnectScreen: () => <p>connect screen</p> }));
vi.mock('../../../utils/active-configurator-transport', () => ({
  getActiveConfiguratorTransport: () => ({ kind: 'serial', sendCommand: mocks.send }),
}));

const OK_CHECKS = ['address', 'reachable', 'certificate', 'websocket'].map((check) => ({
  check,
  status: 'ok',
  finding: null,
  httpStatus: null,
}));
const siteResult = (overrides: object = {}) => ({
  version: '9.9.9',
  applicationUrl: 'https://lab.example.test',
  cause: null,
  checks: OK_CHECKS,
  ...overrides,
});
const API_STATUS = { status: 'connecting_tcp', hostname: 'lab.example.test', port: 443, useSSL: true, deviceId: '7' };
const DIAGNOSIS = { cause: 'none', lastCause: 'none', searchingCertificate: false, readerModuleMissing: false };

/** The reader on the other end of the cable; `api` is what it currently answers to api.status.get. */
function connectReader(api: object, network: object = { wifi_connected: true, wifi_ssid: 'Workshop' }) {
  const reader = { api, silent: false };
  mocks.connection = { kind: 'serial', closedAfterPairing: false, bluetoothLost: false };
  mocks.send.mockImplementation(async ({ topic }: { topic: string }) => {
    if (reader.silent) return null;
    if (topic === 'auth.status.get') return JSON.stringify({ pinIsSet: true });
    if (topic === 'api.status.get') return JSON.stringify(reader.api);
    if (topic === 'network.status.get') {
      mocks.unlocked?.(); // The unlock asks for this one; what comes after it is the page reading the reader.
      mocks.unlocked = undefined;
      return JSON.stringify(network);
    }
    if (topic === 'network.wifi.ssids.get') return '[]';
    return '{}';
  });
  return reader;
}

const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const pick = (name: string | RegExp) => userEvent.click(screen.getByRole('option', { name }));

describe('ConnectionHelp', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.baseUrl = 'https://lab.example.test';
    mocks.connection = { kind: null, closedAfterPairing: false, bluetoothLost: false };
    mocks.browser.mockResolvedValue(true);
    mocks.testSite.mockResolvedValue(siteResult());
    render(
      <MemoryRouter>
        <ConnectionHelp />
      </MemoryRouter>,
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('says that a good site test does not prove the network of the reader', async () => {
    await click('Start test');
    expect(await screen.findByText('No fault found in Attraccess')).toBeVisible();
    expect(screen.getByText(/may still be unable to reach the server from its own network/)).toBeVisible();
    expect(mocks.testSite).toHaveBeenCalledWith({});
  });

  it('names the proxy, and keeps that as the result', async () => {
    mocks.browser.mockResolvedValue(false);
    const websocket = { check: 'websocket', status: 'failed', finding: 'not_forwarded', httpStatus: 404 };
    mocks.testSite.mockResolvedValue(
      siteResult({ cause: 'proxy-websocket', checks: [...OK_CHECKS.slice(0, 3), websocket] }),
    );
    await click('Start test');
    expect(await screen.findByText('The proxy does not forward WebSockets')).toBeVisible();
    expect(screen.getByText(/the WebSocket connection is not forwarded/)).toBeVisible();
    expect(screen.getByRole('link', { name: /documentation/ })).toHaveAttribute(
      'href',
      '/docs/#/en/attractap/connection-help?id=proxy-websocket',
    );

    await click('Next: check the Attractap');
    await click('Show result');
    expect(screen.getByText('The proxy does not forward WebSockets')).toBeVisible();
  });

  it('does not call it broken when the server cannot reach its own address, and points out a different one', async () => {
    const checks = OK_CHECKS.map((check, i) => (i === 0 ? check : { ...check, status: 'not_tested' }));
    mocks.testSite.mockResolvedValue(siteResult({ checks, applicationUrl: 'https://other.example.test' }));
    await click('Start test');
    expect(await screen.findByText('Parts could not be tested from here')).toBeVisible();
    expect(screen.getByText(/the Application URL in the settings is https:\/\/other.example.test/)).toBeVisible();
    expect(screen.queryByText('No fault found in Attraccess')).toBeNull();

    await click('Next: check the Attractap');
    await click('Show result');
    expect(screen.getByText('No fault found, but not everything could be tested')).toBeVisible();
  });

  it('claims nothing when nothing was checked', async () => {
    await click('Next: check the Attractap');
    await click('Show result');
    expect(screen.getByText('Nothing has been checked yet')).toBeVisible();
  });

  it('goes on with the browser test alone when the server refuses', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.testSite.mockRejectedValue(new Error('429'));
    await click('Start test');
    expect(await screen.findByText(/The server could not run its part/)).toBeVisible();
    expect(screen.queryByText('No fault found in Attraccess')).toBeNull();
  });

  it('explains what a reader shows, without a cable, and copies the result', async () => {
    await click('Next: check the Attractap');
    await pick(/Say what it shows/);
    await pick(/Attractap Lite/);
    await pick('The ring blinks red once, then pauses');
    await click('Show result');
    expect(screen.getByText('This can have several causes. Go through them from top to bottom.')).toBeVisible();
    expect(screen.getByText('Possible cause 1: The server does not answer')).toBeVisible();
    expect(screen.getByText('Possible cause 2: Attraccess is not running')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Result' })).toHaveFocus();

    await click('Copy result for support');
    expect(await navigator.clipboard.readText()).toMatch(
      /Attraccess version: 9.9.9[^]*Reader shows: blink1 \(lite\)[^]*Result: unreachable, server-down/,
    );
    expect(mocks.toast.success).toHaveBeenCalled();

    await click('Back');
    expect(screen.getByRole('option', { name: /blinks red once/ })).toHaveAttribute('aria-selected', 'true');
  });

  async function unlockReader(onceUnlocked?: () => void) {
    await click('Next: check the Attractap');
    const pin = await screen.findByRole('textbox', { name: 'PIN' }, { timeout: 10_000 });
    await userEvent.type(pin, '1234');
    mocks.unlocked = onceUnlocked;
    await click('Unlock');
  }

  it('reads the cause from the reader, applies this server and follows it until it is connected', async () => {
    const reader = connectReader({
      ...API_STATUS,
      hostname: 'wrong.example.test',
      diagnosis: { ...DIAGNOSIS, cause: 'address' },
    });
    await unlockReader();
    expect(await screen.findByText('The server address is wrong')).toBeVisible();
    expect(screen.getByText('Wi-Fi Workshop')).toBeVisible();

    reader.api = { ...API_STATUS, diagnosis: DIAGNOSIS };
    await click('Apply current server');
    expect(mocks.send).toHaveBeenCalledWith(
      {
        topic: 'api.configuration.set',
        payload: JSON.stringify({ hostname: 'lab.example.test', port: 443, useSSL: true, authCode: '1234' }),
      },
      true,
      15_000,
    );
    expect(await screen.findByText('The Attractap is trying to connect')).toBeVisible();

    reader.api = { ...API_STATUS, status: 'authenticated', diagnosis: DIAGNOSIS };
    expect(await screen.findByText('The Attractap is connected', undefined, { timeout: 10_000 })).toBeVisible();
    await click('Show result');
    expect(screen.getByText('Everything is fine')).toBeVisible();

    // The result follows the reader, and going back needs no PIN again.
    reader.api = { ...API_STATUS, diagnosis: { ...DIAGNOSIS, cause: 'server-down' } };
    await waitFor(() => expect(screen.queryByText('Everything is fine')).toBeNull(), { timeout: 10_000 });
    await click('Back');
    expect(screen.getByText('Attraccess is not running')).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'PIN' })).toBeNull();
  }, 30_000);

  it('goes on reading after the first answer is missing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const reader = connectReader({ ...API_STATUS, diagnosis: { ...DIAGNOSIS, cause: 'unreachable' } });
    await unlockReader(() => (reader.silent = true));
    expect(await screen.findByText(/The Attractap does not answer/)).toBeVisible();
    reader.silent = false;
    expect(await screen.findByText('The server does not answer', undefined, { timeout: 10_000 })).toBeVisible();
    expect(screen.queryByText(/The Attractap does not answer/)).toBeNull();
  }, 30_000);

  it('offers this server to a reader without one', async () => {
    connectReader({ ...API_STATUS, hostname: '', port: 0, diagnosis: DIAGNOSIS });
    await unlockReader();
    expect(await screen.findByText('No server is set on the Attractap')).toBeVisible();
    expect(screen.getByText('Not set')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Apply current server' })).toBeEnabled();
    expect(screen.queryByText('The Attractap is trying to connect')).toBeNull();
  }, 30_000);

  it('does not put localhost on a reader', async () => {
    mocks.baseUrl = 'http://localhost:4200';
    connectReader({ ...API_STATUS, diagnosis: { ...DIAGNOSIS, cause: 'unreachable' } });
    await unlockReader();
    expect(await screen.findByText(/You opened this page at localhost/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Apply current server' })).toBeNull();
  }, 30_000);

  it('says that a reader works at another address, once', async () => {
    connectReader({ ...API_STATUS, hostname: 'other.example.test', status: 'authenticated', diagnosis: DIAGNOSIS });
    await unlockReader();
    expect(await screen.findByText('The Attractap is connected, but at a different address')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Apply current server' })).toBeEnabled();
    expect(screen.queryByText('The Attractap uses a different address than this page')).toBeNull();
  }, 30_000);

  it('offers the Wi-Fi form when the network is the cause', async () => {
    connectReader({ ...API_STATUS, diagnosis: { ...DIAGNOSIS, cause: 'network' } }, { wifi_connected: false });
    await unlockReader();
    expect(await screen.findByText('The Attractap has no network')).toBeVisible();
    expect(screen.getByLabelText(/password/i, { selector: 'input' })).toBeVisible();
    await waitFor(() =>
      expect(mocks.send).toHaveBeenCalledWith(
        expect.objectContaining({ topic: 'network.wifi.ssids.get' }),
        true,
        expect.any(Number),
      ),
    );
  }, 30_000);

  it('falls back to what the reader shows when its firmware reports no cause', async () => {
    connectReader(API_STATUS);
    await unlockReader();
    const notice = await screen.findByText('This firmware cannot name the cause');
    expect(notice).toBeVisible();
    await click('Say what it shows');
    await waitFor(() => expect(screen.getByRole('listbox', { name: 'What kind of device is it?' })).toBeVisible());
    expect(
      within(screen.getByRole('listbox', { name: 'What kind of device is it?' })).getAllByRole('option'),
    ).toHaveLength(3);
  }, 30_000);
});
