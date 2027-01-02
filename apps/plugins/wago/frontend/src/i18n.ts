import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import setupEn from './setup/setup.en.json';
import setupDe from './setup/setup.de.json';
import revisionsEn from './revisions.en.json';
import revisionsDe from './revisions.de.json';
import diagnosticsEn from './diagnostics.en.json';
import diagnosticsDe from './diagnostics.de.json';
import channelsEn from './channels.en.json';
import channelsDe from './channels.de.json';
import modbusEn from './modbus.en.json';
import modbusDe from './modbus.de.json';
import fieldsEn from './fields.en.json';
import fieldsDe from './fields.de.json';
import serverMessagesDe from './server-messages.de.json';
import panelEn from './panel.en.json';
import panelDe from './panel.de.json';
import managementEn from './management.en.json';
import managementDe from './management.de.json';
import deviceUiEn from './device-ui.en.json';
import deviceUiDe from './device-ui.de.json';

// Legacy API message IDs are English strings. Translate known IDs without
// changing persisted diagnostics or the wire contract. Unknown text stays literal.
const serverMessagesEn = Object.fromEntries(Object.keys(serverMessagesDe).map((message) => [message, message]));

// Recognize only templates emitted by our legacy API. Captured identifiers and
// values remain data; the surrounding message follows the core language.
const serverMessagePatterns: {
  pattern: RegExp;
  key: string;
  parameters: string[];
  referenceParameter?: string;
}[] = [
  {
    pattern: /^Manual credential revocation is required: (.+)$/,
    key: 'Manual credential revocation is required: {{instructions}}',
    parameters: ['instructions'],
  },
  { pattern: /^MQTT server (\d+) not found$/, key: 'MQTT server {{id}} not found', parameters: ['id'] },
  {
    pattern: /^Cannot publish configuration: (.+)$/,
    key: 'Cannot publish configuration: {{reason}}',
    parameters: ['reason'],
  },
  { pattern: /^version must be (\d+)$/, key: 'version must be {{version}}', parameters: ['version'] },
  { pattern: /^duplicate id (.+)$/, key: 'duplicate id {{id}}', parameters: ['id'] },
  { pattern: /^must be one of: (.+)$/, key: 'must be one of: {{values}}', parameters: ['values'] },
  { pattern: /^duplicate capability (.+)$/, key: 'duplicate capability {{capability}}', parameters: ['capability'] },
  {
    pattern: /^Protocol version "(.+)" is invalid; install a CC100 runtime using protocol (\d+)\.x\.$/,
    key: 'Protocol version "{{version}}" is invalid; install a CC100 runtime using protocol {{major}}.x.',
    parameters: ['version', 'major'],
  },
  {
    pattern: /^Protocol (.+) is incompatible; this plugin supports protocol (\d+)\.x\.$/,
    key: 'Protocol {{version}} is incompatible; this plugin supports protocol {{major}}.x.',
    parameters: ['version', 'major'],
  },
  {
    pattern: /^Controller is missing required capabilities: (.+)\. Update the CC100 runtime\.$/,
    key: 'Controller is missing required capabilities: {{capabilities}}. Update the CC100 runtime.',
    parameters: ['capabilities'],
  },
  { pattern: /^(.+) must be an (array|object)$/, key: '{{path}} must be an {{type}}', parameters: ['path', 'type'] },
  {
    pattern: /^(logical channel|physical point) (.*) does not exist in this snapshot$/,
    key: '{{type}} {{id}} does not exist in this snapshot',
    parameters: ['type', 'id'],
    referenceParameter: 'id',
  },
  {
    pattern: /^(DIO\d+|D[IO]\d+) requires an (input|output) channel$/,
    key: '{{terminal}} requires an {{direction}} channel',
    parameters: ['terminal', 'direction'],
  },
  {
    pattern: /^select ((?:DIO|DO)\d+–(?:DIO|DO)\d+) or (DI\d+–DI\d+)$/,
    key: 'select {{outputs}} or {{inputs}}',
    parameters: ['outputs', 'inputs'],
  },
  {
    pattern: /^configure (pulse|guard|feedback|measurement) settings for this capability$/,
    key: 'configure {{capability}} settings for this capability',
    parameters: ['capability'],
  },
  {
    pattern:
      /^The controller at (\d{1,3}(?:\.\d{1,3}){3}) did not answer on SSH port 22 \(no route or timed out\)\. Check its power, cable and IP address\.$/,
    key: 'The controller at {{host}} did not answer on SSH port 22 (no route or timed out). Check its power, cable and IP address.',
    parameters: ['host'],
  },
  {
    pattern:
      /^The controller at (\d{1,3}(?:\.\d{1,3}){3}) refused the connection on port 22: SSH is disabled or not running\. Enable SSH on the controller \(WBM › Ports and Services › SSH\) and try again\.$/,
    key: 'The controller at {{host}} refused the connection on port 22: SSH is disabled or not running. Enable SSH on the controller (WBM › Ports and Services › SSH) and try again.',
    parameters: ['host'],
  },
  {
    pattern:
      /^Something answered on port 22 at (\d{1,3}(?:\.\d{1,3}){3}), but it is not an SSH server\. Check the controller's IP address\.$/,
    key: "Something answered on port 22 at {{host}}, but it is not an SSH server. Check the controller's IP address.",
    parameters: ['host'],
  },
  {
    pattern:
      /^The controller offers no SSH host key Attraccess accepts \(offered: (.+)\)\. Supported: Ed25519, ECDSA, RSA ≥ 2048 bits\.$/,
    key: 'The controller offers no SSH host key Attraccess accepts (offered: {{offered}}). Supported: Ed25519, ECDSA, RSA ≥ 2048 bits.',
    parameters: ['offered'],
  },
];

export const wagoTranslations = {
  en: {
    ...serverMessagesEn,
    ...en,
    setup: setupEn,
    revisions: revisionsEn,
    diagnostics: diagnosticsEn,
    channels: channelsEn,
    modbus: modbusEn,
    fields: fieldsEn,
    panel: panelEn,
    management: managementEn,
    deviceUi: deviceUiEn,
  },
  de: {
    ...serverMessagesDe,
    ...de,
    setup: setupDe,
    revisions: revisionsDe,
    diagnostics: diagnosticsDe,
    channels: channelsDe,
    modbus: modbusDe,
    fields: fieldsDe,
    panel: panelDe,
    management: managementDe,
    deviceUi: deviceUiDe,
  },
};

export const useWagoTranslations = () => {
  const translations = useTranslations(wagoTranslations);
  const translateBackendMessage = (
    message: string | null | undefined,
    referenceNames?: Record<string, string>,
  ): string => {
    if (!message) return '';
    for (const { pattern, key, parameters, referenceParameter } of serverMessagePatterns) {
      const match = message.match(pattern);
      if (!match) continue;
      const data = Object.fromEntries(
        parameters.map((parameter, index) => {
          const value = match[index + 1];
          // A message that carries another one.
          if (parameter === 'reason') return [parameter, translateBackendMessage(value, referenceNames)];
          const label = ['type', 'direction', 'capability'].includes(parameter);
          return [
            parameter,
            parameter === referenceParameter && referenceNames?.[value]
              ? referenceNames[value]
              : label && translations.tExists(value)
                ? translations.t(value)
                : value,
          ];
        }),
      );
      return translations.t(key, data);
    }
    return translations.tExists(message) ? translations.t(message) : message;
  };
  return {
    ...translations,
    tBackendMessage: (message: string | null | undefined) => translateBackendMessage(message),
    tValidationMessage: translateBackendMessage,
  };
};
