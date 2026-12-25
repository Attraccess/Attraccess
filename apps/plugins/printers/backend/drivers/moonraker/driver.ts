// Klipper printers through Moonraker (Mainsail, Fluidd, many vendor firmwares).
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
import type { PrinterInfo, ServerInfo, SystemInfo } from './api-types';
import { DEFAULT_PORT, MoonrakerClient } from './client';
import { FILE_EXTENSIONS, MoonrakerConnection } from './connection';

const failed = (result: TestResultCode): TestResult => ({ result, serial: null, name: null, model: null });

/** The board serial of the host, else the MAC address of its network card. */
export function identityOf(info: SystemInfo | null): string | null {
  const system = info?.system_info;
  const serial = asText(system?.cpu_info?.serial_number, 100);
  if (serial && !/^0+$/.test(serial)) return serial;
  const network = Object.entries(system?.network ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const ordered = [...network.filter(([name]) => /^(eth|en|wl)/.test(name)), ...network];
  for (const [, adapter] of ordered) {
    const mac = asText(adapter?.mac_address, 40)?.toUpperCase();
    if (mac && !/^(00:){5}00$/.test(mac)) return mac;
  }
  return null;
}

async function test(config: DriverConfig, context: DriverContext): Promise<TestResult> {
  const client = new MoonrakerClient(config, context.timing.requestTimeoutMs);
  try {
    const server = await client.get<ServerInfo>('/server/info');
    if (typeof server?.klippy_state !== 'string') return failed('wrong_device');
    const system = await client.get<SystemInfo>('/machine/system_info').catch(() => null);
    const printer = await client.get<PrinterInfo>('/printer/info').catch(() => null);
    return { result: 'ok', serial: identityOf(system), name: asText(printer?.hostname, 100), model: null };
  } catch (error) {
    const code = error instanceof PrinterError ? error.code : 'unreachable';
    context.logger.debug(`Moonraker test failed: ${code}`);
    if (code === 'auth_failed') return failed('auth_failed');
    // It answered, but not as Moonraker does.
    return failed(code === 'rejected' ? 'wrong_device' : 'unreachable');
  }
}

export const foundPrinters = (answers: MdnsAnswer[]): FoundPrinter[] =>
  answers.map(({ address, name }) => ({
    driver: 'moonraker',
    name,
    host: address,
    port: null,
    serial: null,
    model: null,
  }));

async function discover(timeoutMs: number): Promise<FoundPrinter[]> {
  return foundPrinters(await browse('_moonraker._tcp.local', timeoutMs));
}

export const moonrakerDriver: PrinterDriver = {
  id: 'moonraker',
  name: 'Klipper',
  description: { en: 'Klipper with Moonraker', de: 'Klipper mit Moonraker' },
  steps: [
    {
      en: 'Enter the address of the Klipper computer. A key is only needed when Moonraker asks for one.',
      de: 'Geben Sie die Adresse des Klipper-Rechners ein. Ein Schlüssel ist nur nötig, wenn Moonraker ihn verlangt.',
    },
  ],
  statusOnlyHelp: {
    en: 'The printer only reports its status. Check that Moonraker trusts this server.',
    de: 'Der Drucker meldet nur seinen Status. Prüfen Sie, ob Moonraker diesem Server vertraut.',
  },
  defaultPort: DEFAULT_PORT,
  setup: [
    {
      key: 'host',
      label: { en: 'Address', de: 'Adresse' },
      help: { en: 'IP address or host name of the printer', de: 'IP-Adresse oder Hostname des Druckers' },
      type: 'text',
      required: true,
    },
    {
      key: 'port',
      label: { en: 'Port', de: 'Port' },
      help: { en: 'Usually 7125', de: 'In der Regel 7125' },
      type: 'number',
      required: false,
    },
    {
      key: 'apiKey',
      label: { en: 'API key', de: 'API-Schlüssel' },
      help: {
        en: 'Only needed when Moonraker does not trust the address of this server',
        de: 'Nur nötig, wenn Moonraker der Adresse dieses Servers nicht vertraut',
      },
      type: 'password',
      required: false,
      secret: true,
    },
  ],
  fileExtensions: FILE_EXTENSIONS,
  discover,
  test,
  connect: (config, context, sink) => new MoonrakerConnection(config, context, sink),
};
