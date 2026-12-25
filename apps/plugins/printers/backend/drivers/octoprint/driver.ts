// Printers behind OctoPrint.
import {
  PrinterError,
  type DriverConfig,
  type DriverContext,
  type FoundPrinter,
  type PrinterDriver,
  type TestResult,
  type TestResultCode,
} from '../contract';
import { browse, type MdnsAnswer } from '../shared/mdns';
import { asText } from '../shared/values';
import type { CurrentUser, Settings } from './api-types';
import { authorize } from './authorize';
import { OctoPrintClient } from './client';
import { controls, OctoPrintConnection } from './connection';
import { FILE_EXTENSIONS } from './files';

const failed = (result: TestResultCode): TestResult => ({ result, serial: null, name: null, model: null });

async function profileModel(client: OctoPrintClient): Promise<string | null> {
  const answer = await client.get<{ profiles?: Record<string, { current?: unknown; model?: unknown }> }>(
    '/api/printerprofiles',
  );
  return asText(Object.values(answer?.profiles ?? {}).find((profile) => profile?.current === true)?.model, 100);
}

async function test(config: DriverConfig, context: DriverContext): Promise<TestResult> {
  const client = new OctoPrintClient(config, context.timing.requestTimeoutMs);
  try {
    const version = await client.get<{ text?: unknown }>('/api/version');
    // PrusaLink and others answer this path too.
    if (!asText(version?.text)?.startsWith('OctoPrint')) return failed('wrong_device');
    const user = await client.get<CurrentUser>('/api/currentuser');
    const settings = await client.get<Settings>('/api/settings').catch(() => null);
    return {
      result: controls(user) ? 'ok' : 'status_only',
      // OctoPrint tells no hardware id; this one belongs to the installation and does not change.
      serial: asText(settings?.plugins?.discovery?.upnpUuid, 100),
      name: asText(settings?.appearance?.name, 100),
      model: await profileModel(client).catch(() => null),
    };
  } catch (error) {
    const code = error instanceof PrinterError ? error.code : 'unreachable';
    context.logger.debug(`OctoPrint test failed: ${code}`);
    if (code === 'auth_failed') return failed('auth_failed');
    // It answered, but not as OctoPrint does.
    return failed(code === 'rejected' ? 'wrong_device' : 'unreachable');
  }
}

export const foundPrinters = (answers: MdnsAnswer[]): FoundPrinter[] =>
  answers.map(({ address, name }) => ({
    driver: 'octoprint',
    name,
    host: address,
    port: null,
    serial: null,
    model: null,
  }));

async function discover(timeoutMs: number): Promise<FoundPrinter[]> {
  return foundPrinters(await browse('_octoprint._tcp.local', timeoutMs));
}

export const octoprintDriver: PrinterDriver = {
  id: 'octoprint',
  name: 'OctoPrint',
  setup: [
    {
      key: 'host',
      label: { en: 'Address', de: 'Adresse' },
      help: { en: 'IP address or host name of OctoPrint', de: 'IP-Adresse oder Hostname von OctoPrint' },
      type: 'text',
      required: true,
    },
    {
      key: 'port',
      label: { en: 'Port', de: 'Port' },
      help: { en: 'Usually 80', de: 'In der Regel 80' },
      type: 'number',
      required: false,
    },
    {
      key: 'apiKey',
      label: { en: 'API key', de: 'API-Schlüssel' },
      help: {
        en: 'From OctoPrint under Settings → Application Keys, or confirm the request in OctoPrint',
        de: 'In OctoPrint unter Einstellungen → Application Keys, oder Sie bestätigen die Anfrage in OctoPrint',
      },
      type: 'password',
      required: true,
      secret: true,
    },
  ],
  fileExtensions: FILE_EXTENSIONS,
  discover,
  test,
  connect: (config, context, sink) => new OctoPrintConnection(config, context, sink),
  authorize,
};
