import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
// Integration test: verify the independent plugin catalogs against the same host language store.
// eslint-disable-next-line @nx/enforce-module-boundaries
import rabbitmqDe from './../../../rabbitmq/frontend/src/de.json';
// eslint-disable-next-line @nx/enforce-module-boundaries
import rabbitmqEn from './../../../rabbitmq/frontend/src/en.json';
// eslint-disable-next-line @nx/enforce-module-boundaries
import { useRabbitmqTranslations } from './../../../rabbitmq/frontend/src/i18n';
// eslint-disable-next-line @nx/enforce-module-boundaries
import shellyDe from './../../../shelly/frontend/src/de.json';
// eslint-disable-next-line @nx/enforce-module-boundaries
import shellyEn from './../../../shelly/frontend/src/en.json';
// eslint-disable-next-line @nx/enforce-module-boundaries
import { useShellyTranslations } from './../../../shelly/frontend/src/i18n';
import { pulseBehaviorError } from './../../channel-behavior';
import { CONFIGURATION_LIMIT_MESSAGES } from './../../shared/configuration-limits';
import { BUILTIN_MODBUS_PROFILES, duplicateProfile } from '../../modbus/model';
import { emptyConfiguration, pathLabel } from './configuration/model';
import { ConfigurationErrors } from './configuration/ConfigurationErrors';
import { useWagoTranslations, wagoTranslations } from './i18n';
import { modbusDisplayName } from './configuration/modbus/modbus-labels';

beforeEach(() => {
  vi.stubGlobal('localStorage', { setItem: vi.fn() });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
  vi.unstubAllGlobals();
});

function leaves(record: Record<string, unknown>, prefix = ''): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record).flatMap(([key, value]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      return typeof value === 'string'
        ? [[path, value]]
        : Object.entries(leaves(value as Record<string, unknown>, path));
    }),
  );
}

{
  it('all official plugins follow the core language before mounting and switch without remounting', () => {
    useTranslationState.getState().setLanguage('de');
    const { result } = renderHook(() => ({
      wago: useWagoTranslations(),
      shelly: useShellyTranslations(),
      rabbitmq: useRabbitmqTranslations(),
    }));
    expect(result.current.wago.t('deviceUi.add.name')).toBe('WAGO-Steuerung');
    expect(result.current.shelly.t('devices.table')).toBe('Shelly-Geräte');
    expect(result.current.rabbitmq.t('users.title')).toBe('RabbitMQ-Benutzer');
    act(() => useTranslationState.getState().setLanguage('en'));
    expect(result.current.wago.t('deviceUi.add.name')).toBe('WAGO controller');
    expect(result.current.shelly.t('devices.table')).toBe('Shelly devices');
    expect(result.current.rabbitmq.t('users.title')).toBe('RabbitMQ users');
  });
}

{
  it('shows every configuration limit refusal in English and German', () => {
    const { result } = renderHook(() => useWagoTranslations());
    const messages = [
      ...Object.values(CONFIGURATION_LIMIT_MESSAGES),
      // Disabled-channel gating, by the server's exact text.
      'This configuration disables channels, but the CC100 runtime on this controller cannot disable channels. Update the CC100 runtime, or enable every channel before publishing.',
    ];
    for (const message of messages) expect(result.current.tBackendMessage(message)).toBe(message);
    act(() => useTranslationState.getState().setLanguage('de'));
    for (const message of messages) {
      const german = result.current.tBackendMessage(message);
      expect(german).not.toBe(message);
      expect(german.length).toBeGreaterThan(10);
    }
  });
}

{
  it('translates retained backend messages, statuses and builtin names while preserving custom names and diagnostics', () => {
    const { result } = renderHook(() => useWagoTranslations());
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(result.current.tBackendMessage('unique non-empty ID required')).toBe(
      'Eindeutige, nicht leere ID erforderlich',
    );
    expect(result.current.tBackendMessage('off (runtime default)')).toBe('Aus (Standard der Laufzeitumgebung)');
    expect(result.current.tBackendMessage('logical channel input-42 does not exist in this snapshot')).toBe(
      'Logischer Kanal input-42 ist in dieser Konfigurationsaufnahme nicht vorhanden',
    );
    expect(result.current.tBackendMessage('Unknown diagnostic: device-42')).toBe('Unknown diagnostic: device-42');
    expect(result.current.tBackendMessage(undefined)).toBe('');
    const builtin = BUILTIN_MODBUS_PROFILES[0];
    expect(modbusDisplayName(builtin, 'Active power', result.current.tBackendMessage)).toBe('Wirkleistung');
    expect(modbusDisplayName(duplicateProfile(builtin, 'custom'), 'Active power', result.current.tBackendMessage)).toBe(
      'Active power',
    );
    expect(result.current.t('remove.question', { name: 'R&D <Workshop>' })).toBe(
      'R&D <Workshop> aus Attraccess entfernen?',
    );
  });
}

{
  it('preserves literal validation text and resolves only exact references in recognized messages', () => {
    const messages = [
      'Unknown diagnostic: point-10 / on / Connection closed',
      'physical point point-10 does not exist in this snapshot',
      'physical point point-100 does not exist in this snapshot',
    ];
    const { container } = render(
      <ConfigurationErrors
        errors={messages.map((message, index) => ({
          path: `$.logicalChannels[${index}].physicalPointId`,
          code: 'missing_reference',
          message,
        }))}
        snapshot={emptyConfiguration}
        names={{ point: 'Wrong substring', 'point-10': 'R&D <Workshop>', on: 'Unrelated alias' }}
      />,
    );
    const texts = () => [...container.querySelectorAll('li')].map((item) => item.textContent);
    expect(texts()[0]).toContain(messages[0]);
    expect(texts()[1]).toContain('physical point R&D <Workshop> does not exist in this snapshot');
    expect(texts()[2]).toContain(messages[2]);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(texts()[0]).toContain(messages[0]);
    expect(texts()[1]).toContain(
      'Physischer Punkt R&D <Workshop> ist in dieser Konfigurationsaufnahme nicht vorhanden',
    );
    expect(texts()[2]).toContain('Physischer Punkt point-100 ist in dieser Konfigurationsaufnahme nicht vorhanden');
  });
}

{
  it('localizes nested and indexed path headings', () => {
    const { result } = renderHook(() => useWagoTranslations());
    act(() => useTranslationState.setState({ language: 'de' }));
    const headings = {
      'logicalChannels[0].range.minimum': 'fields.minimum',
      'logicalChannels[0].range.maximum': 'fields.maximum',
      'logicalChannels[0].measurement.scale': 'fields.scale',
      'logicalChannels[0].measurement.offset': 'fields.offset',
      'logicalChannels[0].capabilities[1]': 'fields.capabilities',
      'logicalChannels[0].disconnectPolicy.timeoutMs': 'fields.disconnectPolicy_timeoutMs',
      'physicalPoints[0].hardwareProfile': 'fields.hardwareProfile',
      'physicalPoints[0].modbus.deviceId': 'fields.modbus_deviceId',
      'physicalPoints[0].modbus.measurementId': 'fields.modbus_measurementId',
      'physicalPoints[0].modbus.actionId': 'fields.modbus_actionId',
      'modbus.connections[0].parity': 'modbus.parity',
      'modbus.profiles[0].measurements[0].byteOrder': 'modbus.byteOrder',
    };
    for (const [path, key] of Object.entries(headings)) {
      expect(result.current.tExists(key), key).toBe(true);
      expect(pathLabel(`$.${path}`, emptyConfiguration, {}, result.current.t)).toContain(result.current.t(key));
    }
  });
}

it.each([
  ['WAGO', wagoTranslations.en, wagoTranslations.de],
  ['Shelly', shellyEn, shellyDe],
  ['RabbitMQ', rabbitmqEn, rabbitmqDe],
])('%s has matching catalog keys and interpolation variables in both languages', (_, en, de) => {
  const english = leaves(en as Record<string, unknown>);
  const german = leaves(de as Record<string, unknown>);
  expect(Object.keys(german).sort()).toEqual(Object.keys(english).sort());
  for (const [key, value] of Object.entries(english)) {
    expect(german[key].match(/\{\{[^}]+\}\}/g)?.sort() ?? [], key).toEqual(value.match(/\{\{[^}]+\}\}/g)?.sort() ?? []);
  }
});

it('has an English and German catalog entry for every literal WAGO translation key', () => {
  const english = leaves(wagoTranslations.en as Record<string, unknown>);
  const german = leaves(wagoTranslations.de as Record<string, unknown>);
  const exists = (catalog: Record<string, string>, key: string) =>
    key in catalog ||
    Object.keys(catalog).some((entry) =>
      new RegExp(`^${key.replaceAll('.', '\\.')}[._](zero|one|two|few|many|other)$`).test(entry),
    );
  const sources = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? sources(join(directory, entry.name))
        : /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
          ? [join(directory, entry.name)]
          : [],
    );
  const keys = new Set(
    sources(import.meta.dirname).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/\bt\(\s*'([A-Za-z]+\.[\w.]+)'/g)].map((match) => match[1]),
    ),
  );
  expect(keys.size).toBeGreaterThan(100);
  for (const key of keys) {
    expect(exists(english, key), key).toBe(true);
    expect(exists(german, key), key).toBe(true);
  }
});

{
  it.each([
    'The controller configuration changed. Reload the page and try again.',
    'Another controller operation is active. Retry after it finishes.',
    'Another operation is running on this controller. Try again when it finishes.',
    'Set the controller up again first.',
    'Live updates are temporarily unavailable.',
    'The controller is not ready for this change. Try again in a few minutes.',
    'The audit log is unavailable. Try again later.',
    'The controller is still going back to its previous version. Try again in a few minutes.',
    'Removal stopped while connecting to the controller. The controller is still registered. Retry the removal, or use Force delete (the CC100 may then need a factory reset).',
  ])('translates the refusal: %s', (message) => {
    const { result } = renderHook(() => useWagoTranslations());
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(result.current.tExists(message)).toBe(true);
    expect(result.current.tBackendMessage(message)).not.toBe(message);
  });
}

{
  it('translates the actual shared pulse validation message through the host language store', () => {
    const message = pulseBehaviorError(['output', 'pulse'], { durationMs: 0 });
    const { result } = renderHook(() => useWagoTranslations());
    expect(result.current.tValidationMessage(message)).toBe(message);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(result.current.tValidationMessage(message)).toBe(
      'Für Impulse sind die Fähigkeiten Ausgang und Impuls sowie eine positive ganzzahlige Impulsdauer in Millisekunden erforderlich.',
    );
  });
}

{
  it.each([
    ['select DO1–DO4 or DI1–DI8', 'Wählen Sie DO1–DO4 oder DI1–DI8'],
    ['select DIO1–DIO4 or DI1–DI8', 'Wählen Sie DIO1–DIO4 oder DI1–DI8'],
    ['DIO2 requires an output channel', 'DIO2 benötigt einen Kanal für Ausgang'],
    ['MQTT server 7 not found', 'MQTT-Server 7 nicht gefunden'],
    [
      'Cannot publish configuration: Protocol 2.3 is incompatible; this plugin supports protocol 1.x.',
      'Die Konfiguration kann nicht übertragen werden: Protokoll 2.3 ist inkompatibel; dieses Plugin unterstützt Protokoll 1.x.',
    ],
  ])('translates the message with a value in it %s', (message, german) => {
    const { result } = renderHook(() => useWagoTranslations());
    expect(result.current.tBackendMessage(message)).toBe(message);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(result.current.tBackendMessage(message)).toBe(german);
  });
}

{
  it('translates protocol compatibility failures while preserving their identifiers and measurements', () => {
    const { result } = renderHook(() => useWagoTranslations());
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(
      result.current.tBackendMessage(
        'Protocol version "vendor.v2" is invalid; install a CC100 runtime using protocol 1.x.',
      ),
    ).toBe(
      'Protokollversion „vendor.v2“ ist ungültig; installieren Sie eine CC100-Laufzeitumgebung mit Protokoll 1.x.',
    );
    expect(result.current.tBackendMessage('Protocol 2.3 is incompatible; this plugin supports protocol 1.x.')).toBe(
      'Protokoll 2.3 ist inkompatibel; dieses Plugin unterstützt Protokoll 1.x.',
    );
    expect(
      result.current.tBackendMessage(
        'Controller is missing required capabilities: digital-output.v1, diagnostics.v2. Update the CC100 runtime.',
      ),
    ).toBe(
      'Der Steuerung fehlen erforderliche Fähigkeiten: digital-output.v1, diagnostics.v2. Aktualisieren Sie die CC100-Laufzeitumgebung.',
    );
  });
}

it('tells German users of a 751-9402 to connect the X5 field supply', () => {
  const hint = (wagoTranslations.de as { panel: { fieldSupplyHint: string } }).panel.fieldSupplyHint;
  expect(hint).toContain('Schließen Sie diese Versorgung an');
  expect(hint).toContain('sonst bleiben die Ausgänge aus');
});
