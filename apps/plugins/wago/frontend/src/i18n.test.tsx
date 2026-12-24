import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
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
import { CHANNEL_DISABLED_IMPACT_MESSAGE } from '../../backend/configuration/editor';
import type { Freshness, WagoDiagnostics } from './../../diagnostics-types';
import type { ModbusConnection, ModbusProfile, RegisterFormat } from '../../modbus/model';
import { BUILTIN_MODBUS_PROFILES, duplicateProfile } from '../../modbus/model';
import type { CommissioningVerification, WagoConfigurationSnapshot } from './api/client';
import type { Channel } from './configuration/model';
import { changeLabel, emptyConfiguration, readableChangeValue } from './configuration/model';
import {
  ConfigurationChanges,
  ConfigurationErrors,
  ConfigurationMetadataChanges,
} from './configuration/ConfigurationChanges';
import { useWagoTranslations, wagoTranslations } from './i18n';
import { modbusDisplayName } from './configuration/modbus/modbus-labels';
import germanPresets from './presets.de.json';
import englishPresets from './presets.en.json';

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
  it('explains cleanup lock contention in the selected language, including partial cleanup', () => {
    const { result } = renderHook(() => useWagoTranslations());
    const reason =
      'The runtime monitor or another operation did not release the controller lock within 310 seconds. Wait a few minutes and retry cleanup. Do not delete the lock file.';
    const message = `Installation cleanup failed (busy). ${reason}`;
    expect(result.current.tBackendMessage(message)).toBe(message);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(result.current.tBackendMessage(message)).toContain('Steuerungssperre');
    expect(result.current.tBackendMessage(message)).toContain('310 Sekunden');
    expect(
      result.current.tBackendMessage(
        `${message} Runtime cleanup completed; retry cleanup to finish controller preparation and credential revocation.`,
      ),
    ).toContain('Die Laufzeit wurde bereinigt');
  });
}

{
  it('all official plugins follow the core language before mounting and switch without remounting', () => {
    useTranslationState.getState().setLanguage('de');
    const { result } = renderHook(() => ({
      wago: useWagoTranslations(),
      shelly: useShellyTranslations(),
      rabbitmq: useRabbitmqTranslations(),
    }));
    expect(result.current.wago.t('deviceUi.add.name')).toBe('WAGO-CC100-Controller');
    expect(result.current.shelly.t('devices.table')).toBe('Shelly-Geräte');
    expect(result.current.rabbitmq.t('users.title')).toBe('RabbitMQ-Benutzer');
    act(() => useTranslationState.getState().setLanguage('en'));
    expect(result.current.wago.t('deviceUi.add.name')).toBe('WAGO CC100 controller');
    expect(result.current.shelly.t('devices.table')).toBe('Shelly devices');
    expect(result.current.rabbitmq.t('users.title')).toBe('RabbitMQ users');
  });
}

{
  it('shows every configuration limit refusal in English and German', () => {
    const { result } = renderHook(() => useWagoTranslations());
    const messages = [
      ...Object.values(CONFIGURATION_LIMIT_MESSAGES),
      // Disabled-channel gating and flow impact, by the server's exact text.
      'This configuration disables channels, but the CC100 runtime on this controller cannot disable channels. Update the CC100 runtime, or enable every channel before publishing.',
      CHANNEL_DISABLED_IMPACT_MESSAGE,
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
    expect(result.current.tBackendMessage('Confirm controller identity')).toBe('Identität der Steuerung bestätigen');
    expect(result.current.tBackendMessage('Uploading runtime bundle: 42%.')).toBe(
      'Laufzeitpaket wird hochgeladen: 42 %.',
    );
    expect(result.current.tBackendMessage('unique non-empty ID required')).toBe(
      'Eindeutige, nicht leere ID erforderlich',
    );
    expect(result.current.tBackendMessage('key_enrolled')).toBe('Schlüssel registriert');
    expect(result.current.tBackendMessage('off (runtime default)')).toBe('Aus (Standard der Laufzeitumgebung)');
    expect(result.current.tBackendMessage('not applicable')).toBe('Nicht zutreffend');
    expect(result.current.tBackendMessage('logical channel input-42 does not exist in this snapshot')).toBe(
      'Logischer Kanal input-42 ist in dieser Konfigurationsaufnahme nicht vorhanden',
    );
    expect(result.current.tBackendMessage('Channel removed. Existing flow references may fail.')).toBe(
      'Kanal entfernt. Vorhandene Ablaufreferenzen können fehlschlagen.',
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
    act(() => useTranslationState.getState().setLanguage('en'));
    expect(result.current.tBackendMessage('Confirm controller identity')).toBe('Confirm controller identity');
  });
}

{
  it('localizes preset metadata objects and leaves while preserving unknown preset IDs and names', () => {
    const presetId = 'generic-digital-output';
    const changes = [
      {
        path: '$.presets[0]',
        previous: null,
        current: { presetId, channelId: 'channel', guardChannelId: 'guard', feedbackChannelId: 'feedback' },
      },
      { path: '$.presets[0].presetId', previous: 'vendor.preset-v2', current: presetId },
      { path: '$.presets[0].guardChannelId', previous: 'unknown-guard', current: 'guard' },
      { path: '$.presets[0].feedbackChannelId', previous: null, current: 'feedback' },
      { path: '$.names.channel', previous: null, current: presetId },
    ];
    render(
      <ConfigurationMetadataChanges
        changes={changes}
        names={{
          channel: 'Workshop',
          guard: 'R&D <Guard>',
          feedback: 'Door feedback',
          [presetId]: 'Unrelated ID alias',
        }}
      />,
    );
    expect(screen.getByText(`After: ${englishPresets.items[presetId].name}`)).toBeTruthy();
    expect(screen.getByText(/After: Preset:/).textContent).toContain('Guard input: R&D <Guard>');
    expect(screen.getByText(/After: Preset:/).textContent).toContain('Feedback input: Door feedback');
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(screen.getByText(`Nachher: ${germanPresets.items[presetId].name}`)).toBeTruthy();
    expect(screen.getByText('Vorher: vendor.preset-v2')).toBeTruthy();
    expect(screen.getByText(`Nachher: ${presetId}`)).toBeTruthy();
    expect(screen.getByText(/Nachher: Vorlage:/).textContent).toContain(germanPresets.items[presetId].name);
    expect(screen.getByText(/Nachher: Vorlage:/).textContent).toContain('Workshop');
    expect(screen.getByText(/Nachher: Vorlage:/).textContent).toContain('Freigabeeingang: R&D <Guard>');
    expect(screen.getByText(/Nachher: Vorlage:/).textContent).toContain('Rückmeldeeingang: Door feedback');
    expect(screen.getByText('Nachher: R&D <Guard>')).toBeTruthy();
    expect(screen.getByText('Nachher: Door feedback')).toBeTruthy();
    expect(screen.getByText('Vorher: unknown-guard')).toBeTruthy();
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
  it('translates every diagnostic freshness, acknowledgement and commissioning readiness status', () => {
    const statuses = {
      missing: 'Fehlend',
      invalid: 'Ungültig',
      future: 'In der Zukunft',
      stale: 'Veraltet',
      fresh: 'Aktuell',
      unverified: 'Nicht verifiziert',
      ready: 'Bereit',
      not_ready: 'Nicht bereit',
      accepted: 'Akzeptiert',
      duplicate: 'Duplikat',
      rejected: 'Abgelehnt',
      'dispatch-failed': 'Versand fehlgeschlagen',
      timeout: 'Zeitüberschreitung',
    } satisfies Record<
      | Freshness
      | CommissioningVerification['hardwareReadiness']
      | NonNullable<WagoDiagnostics['channels'][number]['acknowledgement']>['status'],
      string
    >;
    const { result } = renderHook(() => useWagoTranslations());
    for (const [status, german] of Object.entries(statuses)) {
      expect(result.current.tBackendMessage(status)).toBe(status);
      act(() => useTranslationState.getState().setLanguage('de'));
      expect(result.current.tBackendMessage(status)).toBe(german);
      act(() => useTranslationState.getState().setLanguage('en'));
    }
  });
}

{
  it('localizes built-in Modbus review names while preserving custom names and metadata overrides', () => {
    const builtin = BUILTIN_MODBUS_PROFILES[0];
    const custom = duplicateProfile(builtin, 'custom-meter');
    custom.name = builtin.name;
    const snapshotFor = (profile: ModbusProfile): WagoConfigurationSnapshot => ({
      ...emptyConfiguration,
      physicalPoints: [
        {
          id: 'meter-point',
          hardwareProfile: 'modbus',
          channel: 0,
          modbus: { deviceId: 'active-power', measurementId: profile.measurements[0].id },
        },
      ],
      modbus: {
        connections: [
          {
            id: 'bus',
            transport: 'tcp',
            host: '192.0.2.1',
            port: 502,
            timeoutMs: 1000,
            reconnectMs: 1000,
            queueLimit: 8,
          },
        ],
        devices: [
          {
            id: 'active-power',
            name: 'Meter.v1',
            connectionId: 'bus',
            unitId: 1,
            profileId: profile.id,
            profileVersion: 1,
          },
        ],
        profiles: [custom],
      },
    });
    const before = snapshotFor(builtin);
    const after = snapshotFor(custom);
    const changes = [
      { path: '$.modbus.devices[0].profileId', previous: builtin.id, current: custom.id },
      {
        path: '$.physicalPoints[0].modbus.measurementId',
        previous: builtin.measurements[0].id,
        current: custom.measurements[0].id,
      },
    ];
    const { rerender } = render(<ConfigurationChanges changes={changes} before={before} after={after} names={{}} />);
    expect(screen.getByText(`Before: ${builtin.name}`)).toBeTruthy();
    expect(screen.getByText(`After: ${custom.name}`)).toBeTruthy();
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(screen.getByText('Vorher: WAGO 879-3020 (4PS) — Modbus RTU')).toBeTruthy();
    expect(screen.getByText('Vorher: Wirkleistung')).toBeTruthy();
    expect(screen.getByText(`Nachher: ${custom.name}`)).toBeTruthy();
    expect(screen.getByText('Nachher: Active power')).toBeTruthy();
    rerender(
      <ConfigurationChanges
        changes={[{ path: '$', previous: null, current: before }]}
        before={null}
        after={before}
        names={{}}
      />,
    );
    expect(screen.getByText(/^Nachher:/).textContent).toContain('Wirkleistung');
    expect(screen.getByText(/^Nachher:/).textContent).toContain('Meter.v1');
    const fullReview = screen.getByText(/^Nachher:/).textContent ?? '';
    expect(fullReview.match(/Name: active-power(?![-\w])/g)).toHaveLength(2);
    rerender(
      <ConfigurationChanges
        changes={[{ path: '$.modbus.profiles[0].measurements[0].id', previous: null, current: 'active-power' }]}
        before={null}
        after={before}
        names={{ 'active-power': 'Unrelated metadata alias' }}
      />,
    );
    expect(screen.getByText('Nachher: active-power')).toBeTruthy();
    rerender(
      <ConfigurationChanges
        changes={[{ path: '$', previous: null, current: after }]}
        before={null}
        after={after}
        names={{}}
      />,
    );
    expect(screen.getByText(/^Nachher:/).textContent).toContain('Active power');
    expect(screen.getByText(/^Nachher:/).textContent).not.toContain('Wirkleistung');
    rerender(
      <ConfigurationChanges
        changes={changes}
        before={before}
        after={after}
        names={{ [builtin.id]: 'My meter.v1', [builtin.measurements[0].id]: 'My power.v2' }}
      />,
    );
    expect(screen.getByText('Vorher: My meter.v1')).toBeTruthy();
    expect(screen.getByText('Vorher: My power.v2')).toBeTruthy();
  });
}

{
  it('translates the backend-owned reasons that diagnostic samples are not current', () => {
    const reasons = {
      untrusted: 'Nicht vertrauenswürdig',
      'incompatible-runtime': 'Inkompatible Laufzeitumgebung',
      'stream-tracking-exhausted': 'Grenze der Datenstromverfolgung erreicht',
      'disconnected-or-unknown': 'Getrennt oder unbekannt',
      'hardware-unavailable': 'Hardware nicht verfügbar',
      'configuration-mismatch': 'Konfigurationsabweichung',
      'recent-fault': 'Aktueller Fehler',
      'state-source-unavailable-or-stale': 'Quellzustand nicht verfügbar oder veraltet',
      'old-or-legacy-stream': 'Alter Datenstrom oder Altversion',
      'source-missing': 'Quellzeit fehlt',
      'source-invalid': 'Ungültige Quellzeit',
      'source-future': 'Quellzeit liegt in der Zukunft',
      'source-stale': 'Quellmesswert veraltet',
    };
    const { result } = renderHook(() => useWagoTranslations());
    for (const [reason, german] of Object.entries(reasons)) {
      expect(result.current.tBackendMessage(reason)).toBe(reason);
      act(() => useTranslationState.getState().setLanguage('de'));
      expect(result.current.tBackendMessage(reason)).toBe(german);
      act(() => useTranslationState.getState().setLanguage('en'));
    }
  });
}

{
  it('resolves Modbus profile references by the selected device version', () => {
    const first = duplicateProfile(BUILTIN_MODBUS_PROFILES[0], 'shared-profile');
    first.name = 'First profile';
    const second = { ...first, version: 2, name: 'Second profile' };
    const snapshot: WagoConfigurationSnapshot = {
      ...emptyConfiguration,
      modbus: {
        connections: [],
        profiles: [first, second],
        devices: [
          {
            id: 'meter',
            name: 'Meter',
            connectionId: 'bus',
            unitId: 1,
            profileId: first.id,
            profileVersion: 2,
          },
        ],
      },
    };
    const { result } = renderHook(() => useWagoTranslations());
    expect(readableChangeValue('$.modbus.devices[0].profileId', first.id, snapshot, {}, result.current.t)).toBe(
      'Second profile',
    );
    expect(readableChangeValue('$', snapshot, snapshot, {}, result.current.t)).toContain('Profile ID: Second profile');
  });
}

{
  it('translates configuration choices by field without translating user names or identifiers', () => {
    const { result } = renderHook(() => useWagoTranslations());
    const renderValue = (path: string, value: unknown) =>
      readableChangeValue(path, value, emptyConfiguration, {}, result.current.t);
    expect(renderValue('$.logicalChannels[0].disconnectPolicy.mode', 'immediate')).toBe('Immediately off');
    act(() => useTranslationState.setState({ language: 'de' }));
    expect(renderValue('$.logicalChannels[0].disconnectPolicy.mode', 'immediate')).toBe('Sofort aus');
    expect(renderValue('$.logicalChannels[0].guard.when', 'on')).toBe('Ein');
    expect(renderValue('$.logicalChannels[0].measurement.kind', 'cumulative')).toBe('kumulativ');
    for (const field of ['unit', 'kind']) {
      expect(
        changeLabel(
          { path: `$.logicalChannels[0].measurement.${field}`, previous: null, current: null },
          null,
          emptyConfiguration,
          {},
          result.current.t,
        ),
      ).toContain(result.current.t(`fields.measurement_${field}`));
    }
    expect(renderValue('$.logicalChannels[0].capabilities', ['input', 'feedback'])).toBe('Eingang, Rückmeldung');
    expect(renderValue('$.logicalChannels[0].enabled', false)).toBe('Nein');
    expect(renderValue('$.logicalChannels[0].enabled', undefined)).toBe('Ja');
    expect(
      changeLabel(
        { path: '$.logicalChannels[0].enabled', previous: undefined, current: false },
        null,
        emptyConfiguration,
        {},
        result.current.t,
      ),
    ).toContain('Kanal aktiviert');
    expect(renderValue('$.logicalChannels[0].name', 'on')).toBe('on');
    expect(renderValue('$.logicalChannels[0].id', 'immediate')).toBe('immediate');
  });
}

{
  it('preserves literal configuration identifiers and unknown values in both languages', () => {
    const { result } = renderHook(() => useWagoTranslations());
    for (const language of ['en', 'de'] as const) {
      act(() => useTranslationState.getState().setLanguage(language));
      for (const value of ['sensor.v1', 'meter-input_2', 'MixedCaseID', 'Unknown.Diagnostic-v2']) {
        for (const field of ['id', 'physicalPointId', 'profile', 'mode']) {
          expect(
            readableChangeValue(`$.logicalChannels[0].${field}`, value, emptyConfiguration, {}, result.current.t),
          ).toBe(value);
        }
        expect(
          readableChangeValue('$.logicalChannels[0]', { id: value }, emptyConfiguration, {}, result.current.t),
        ).toContain(value);
        expect(readableChangeValue('$.logicalChannels[0].id', value, emptyConfiguration, {})).toBe(value);
      }
    }
  });
}

{
  it('covers every configuration enum and reuses editor labels in English and German reviews', () => {
    const choices = {
      mode: { hold: 'channels.hold', immediate: 'channels.immediate', watchdog: 'channels.watchdog' },
      expected: { match: 'channels.match', inverse: 'channels.inverse' },
      when: { on: 'fields.values.on', off: 'fields.values.off' },
      capabilities: {
        output: 'fields.values.output',
        input: 'fields.values.input',
        measurement: 'fields.values.measurement',
        pulse: 'fields.values.pulse',
        guard: 'fields.values.guard',
        feedback: 'fields.values.feedback',
      },
      unit: {
        ampere: 'modbus.options.ampere',
        volt: 'modbus.options.volt',
        watt: 'modbus.options.watt',
        'watt-hour': 'modbus.options.watt-hour',
        percent: 'modbus.options.percent',
        hertz: 'modbus.options.hertz',
        var: 'modbus.options.var',
        'var-hour': 'modbus.options.var-hour',
        'volt-ampere': 'modbus.options.volt-ampere',
        ratio: 'modbus.options.ratio',
        number: 'modbus.options.number',
        second: 'modbus.options.second',
        'pulse-per-kilowatt-hour': 'modbus.options.pulse-per-kilowatt-hour',
      },
      kind: { live: 'modbus.options.live', cumulative: 'modbus.options.cumulative' },
      parity: { none: 'modbus.options.none', even: 'modbus.options.even', odd: 'modbus.options.odd' },
      byteOrder: { big: 'modbus.options.big', little: 'modbus.options.little' },
      wordOrder: { big: 'modbus.options.big', little: 'modbus.options.little' },
      profile: {
        'metered-switched-load': 'presets.items.metered-switched-load.name',
        'pulsed-lock-bank': 'presets.items.pulsed-lock-bank.name',
        'guarded-enable-request': 'presets.items.guarded-enable-request.name',
        'generic-digital-output': 'presets.items.generic-digital-output.name',
        'generic-monitored-input': 'presets.items.generic-monitored-input.name',
      },
    } satisfies {
      mode: Record<Channel['disconnectPolicy']['mode'], string>;
      expected: Record<NonNullable<Channel['feedback']>['expected'], string>;
      when: Record<NonNullable<Channel['guard']>['when'], string>;
      capabilities: Record<Channel['capabilities'][number], string>;
      unit: Record<NonNullable<Channel['measurement']>['unit'], string>;
      kind: Record<NonNullable<NonNullable<Channel['measurement']>['kind']>, string>;
      parity: Record<Extract<ModbusConnection, { transport: 'rtu' }>['parity'], string>;
      byteOrder: Record<RegisterFormat['byteOrder'], string>;
      wordOrder: Record<RegisterFormat['wordOrder'], string>;
      profile: Record<Channel['profile'], string>;
    };
    const { result } = renderHook(() => useWagoTranslations());
    for (const language of ['en', 'de'] as const) {
      act(() => useTranslationState.setState({ language }));
      for (const [field, values] of Object.entries(choices)) {
        for (const [value, key] of Object.entries(values)) {
          expect(result.current.tExists(key), key).toBe(true);
          expect(
            readableChangeValue(`$.logicalChannels[0].${field}`, value, emptyConfiguration, {}, result.current.t),
          ).toBe(result.current.t(key));
          if (language === 'en') {
            expect(readableChangeValue(`$.logicalChannels[0].${field}`, value, emptyConfiguration, {})).toBe(
              result.current.t(key),
            );
          }
        }
      }
      expect(
        readableChangeValue(
          '$.logicalChannels[0].measurement',
          { unit: 'percent', kind: 'cumulative' },
          emptyConfiguration,
          {},
          result.current.t,
        ),
      ).toContain(result.current.t('modbus.options.percent'));
    }
  });
}

{
  it('localizes nested and indexed diff headings while retaining full-path overrides', () => {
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
      expect(
        changeLabel(
          { path: `$.${path}`, previous: null, current: null },
          null,
          emptyConfiguration,
          {},
          result.current.t,
        ),
      ).toContain(result.current.t(key));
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
    'Not enough free storage on the CC100 for this runtime. Free space and retry.',
    'The CC100 is busy with a runtime operation. Retry installation shortly; no preparation was started.',
    'Controller preflight could not be read. Check the explicit SSH credential and supported firmware tools.',
    'Controller preparation failed. Check the runtime release, staging storage and required tools. CODESYS must be stopped and permanently disabled before IO or runtime startup. Clean up any retained preparation attempt before retrying.',
    'Controller preparation cleanup remains unverified. Clean up any runtime transaction first, then retry preparation cleanup. The recovery token is retained; previous workloads are not restored.',
    'Delivery failed. Controller recovery may be required; check access and runtime prerequisites.',
    'Automatic MQTT credential provisioning is unavailable for this server. Check its MQTT settings.',
    'Commissioning SSH host-key scan failed.',
    'Delivery failed; bootstrap credential revocation requires attention.',
    'Installation cleanup or credential revocation failed; finish the retained recovery before retrying delivery.',
    'Automatic claim failed.',
    'Commissioning verifier is unavailable; credential revocation requires attention.',
    'Controller preparation was interrupted. Clean up the retained attempt before retrying.',
    'Commissioning was interrupted.',
    'Controller preparation failed. Check staging storage and required tools. CODESYS must be stopped and permanently disabled before IO or runtime startup. Clean up any retained preparation attempt before retrying.',
    'Runtime prerequisites failed. Check vendor Docker, exclusive onboard IO, available storage and required firmware tools.',
    'Controller UTC inspection or synchronization failed. Enrollment is blocked; retry with fresh install consent and SSH credentials. Check the application UTC clock and the clock tool on the controller. Clock changes are not rolled back by cleanup.',
    'Enrollment or runtime delivery failed. Clean up the retained installation before retrying; previous workloads will not be restored.',
    'Application UTC changed or controller clock verification expired before enrollment. No new enrollment credential was issued; retry with fresh install consent.',
  ])('switches the persisted commissioning failure: %s', (failure) => {
    const { result } = renderHook(() => useWagoTranslations());
    expect(result.current.tBackendMessage(failure)).toBe(failure);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(result.current.tExists(failure)).toBe(true);
    expect(result.current.tBackendMessage(failure)).not.toBe(failure);
    expect(result.current.tBackendMessage('unknown failure <controller>')).toBe('unknown failure <controller>');
  });
}

{
  it.each([
    'Controller UTC could not be confirmed. Enrolment was not restarted.',
    'Only a delivered runtime with an expired enrolment can be enrolled again.',
    'The runtime release changed after this controller was installed. Enrolment was not restarted; clean up the installation and start the commissioning again.',
    'The controller configuration changed. Reload the page and try again.',
    'The controller runtime is being checked or replaced; try again when the controller is online again.',
    'The controller must be online to rotate its credentials. Try again when it is online.',
    'Claim interrupted; it will be retried automatically',
    'No action is needed. Attraccess repeats the claim automatically until the enrollment credential expires.',
    'Another controller operation is active. Retry after it finishes.',
    'Finish the pending MQTT/address change before another controller operation.',
    'MQTT/address change is incomplete. Check its status and retry the saved operation.',
    'Clean up the retained runtime installation before deleting this session.',
    'Clean up the retained controller preparation before deleting this session.',
    'Retain this session for audited managed SSH recovery. Re-enrolment creates a fresh management identity.',
    'Recover the saved management access before deleting this session.',
    'Commissioning enrollment removal failed.',
    'Controller is busy',
    'Controller is busy; retry after its current operation finishes',
    'This controller was set up by an older Attraccess version and has no automatic SSH access, so its credentials cannot be rotated. Remove it (use Force delete if removal stops) and commission it again.',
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
  ])('translates the variant terminal validation message %s', (message, german) => {
    const { result } = renderHook(() => useWagoTranslations());
    expect(result.current.tBackendMessage(message)).toBe(message);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(result.current.tBackendMessage(message)).toBe(german);
  });
}

{
  it('translates runtime failures and protocol compatibility while preserving their identifiers and measurements', () => {
    const { result } = renderHook(() => useWagoTranslations());
    const runtime =
      'Runtime delivery failed: local-timeout, SSH exit unknown, 301s elapsed. Runtime supervisor launch unverified: readiness. Use reviewed recovery before retrying.';
    expect(result.current.tBackendMessage(runtime)).toBe(runtime);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(result.current.tBackendMessage(runtime)).toBe(
      'Laufzeitbereitstellung fehlgeschlagen: Lokales Zeitlimit überschritten, SSH-Exitcode unknown, 301 s vergangen. Start der Laufzeitüberwachung nicht verifiziert: Bereitschaft. Verwenden Sie vor dem erneuten Versuch die geprüfte Wiederherstellung.',
    );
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

{
  it('translates every commissioning scan, identity and SSH failure, keeping addresses, models and versions', async () => {
    const { WAGO_SSH_FAILURE_MESSAGES } = await import('../../backend/commissioning/delivery/ssh-errors');
    const replacement = await import('../../backend/commissioning/delivery/host-key-replacement');
    const { CONTROLLER_IDENTITY_UNREADABLE, FIRMWARE_BASELINE_UNSUPPORTED, firmwareMismatchMessage } =
      await import('../../backend/commissioning/controller-support');
    const { IDENTITY_REFUSAL_NEXT_STEP } = await import('../../backend/commissioning/identity-refusal');
    const unrecognisedModel =
      "Controller model could not be recognised (model 'CC100-751-9412', compatible 'wago,x'). Attraccess commissions WAGO CC100 751-9301, 751-9401, 751-9402, 751-9403 and 751-9404 only.";
    const { result } = renderHook(() => useWagoTranslations());
    const messages = [
      ...Object.values(WAGO_SSH_FAILURE_MESSAGES),
      CONTROLLER_IDENTITY_UNREADABLE,
      FIRMWARE_BASELINE_UNSUPPORTED,
      IDENTITY_REFUSAL_NEXT_STEP,
      replacement.HOST_KEY_REPLACEMENT_STEP,
      replacement.HOST_KEY_REPLACEMENT_DETAIL,
      replacement.HOST_KEY_REPLACED_STEP,
      replacement.HOST_KEY_REPLACED_DETAIL,
      replacement.HOST_KEY_REPLACEMENT_FAILED,
      replacement.HOST_KEY_REPLACEMENT_MISMATCH,
      replacement.PLACEHOLDER_IDENTITY_DETAIL,
      replacement.PLACEHOLDER_TRUSTED_INVENTORY_REFUSAL,
      replacement.PLATFORM_ON_FACTORY_KEY_REFUSAL,
      unrecognisedModel,
      'The controller at 192.168.8.190 did not answer on SSH port 22 (no route or timed out). Check its power, cable and IP address.',
      'The controller at 192.168.8.190 refused the connection on port 22: SSH is disabled or not running. Enable SSH on the controller (WBM › Ports and Services › SSH) and try again.',
      "Something answered on port 22 at 192.168.8.190, but it is not an SSH server. Check the controller's IP address.",
      'The controller offers no SSH host key Attraccess accepts (offered: DSS, RSA-1024). Supported: Ed25519, ECDSA, RSA ≥ 2048 bits.',
      firmwareMismatchMessage('751-9403', '04.06.03(28)'),
      firmwareMismatchMessage('751-9401', '04.09.01(31)'),
      firmwareMismatchMessage('751-9402', '04.10.06(32)'),
      "Controller model could not be recognised (model 'CC100-751-9999', compatible 'wago,unknown'). Attraccess commissions WAGO CC100 751-9301, 751-9401, 751-9402 and 751-9403 only.",
      'The bundled CC100 runtime does not support the 751-9403. Update Attraccess to a release whose runtime supports this model.',
      'WAGO CC100 751-9401 on firmware 04.09.01(31).',
    ];
    for (const message of messages) expect(result.current.tBackendMessage(message)).toBe(message);
    act(() => useTranslationState.getState().setLanguage('de'));
    const german = messages.map((message) => result.current.tBackendMessage(message));
    german.forEach((text, index) => expect(text, messages[index]).not.toBe(messages[index]));
    // The supported list is a parameter: a new variant keeps the German text, with its own conjunction.
    expect(result.current.tBackendMessage(unrecognisedModel)).toBe(
      "Das Steuerungsmodell wurde nicht erkannt (Modell 'CC100-751-9412', compatible 'wago,x'). Attraccess nimmt nur WAGO CC100 751-9301, 751-9401, 751-9402, 751-9403 und 751-9404 in Betrieb.",
    );
    expect(german.slice(-10)).toEqual([
      expect.stringContaining('192.168.8.190'),
      expect.stringContaining('192.168.8.190'),
      expect.stringContaining('192.168.8.190'),
      expect.stringContaining('DSS, RSA-1024'),
      expect.stringMatching(/751-9403.*04\.06\.03\(28\).*04\.09\.01\(31\) oder 04\.10\.06\(32\)/),
      expect.stringContaining('751-9401'),
      expect.stringMatching(/751-9402.*04\.10\.06\(32\).*04\.10\.06\(32\)/),
      expect.stringMatching(/CC100-751-9999.*wago,unknown/),
      expect.stringContaining('751-9403'),
      expect.stringMatching(/751-9401.*04\.09\.01\(31\)/),
    ]);
  });
}

it('tells German users of a 751-9402 to connect the X5 field supply', () => {
  const hint = (wagoTranslations.de as { panel: { fieldSupplyHint: string } }).panel.fieldSupplyHint;
  expect(hint).toContain('Schließen Sie diese Versorgung an');
  expect(hint).toContain('sonst bleiben die Ausgänge aus');
});
