import managedRuntimeEn from './managed-runtime.en.json';
import managedRuntimeDe from './managed-runtime.de.json';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import commissioningEn from './commissioning.en.json';
import commissioningDe from './commissioning.de.json';
import revisionsEn from './revisions.en.json';
import revisionsDe from './revisions.de.json';
import artifactsEn from './artifacts.en.json';
import artifactsDe from './artifacts.de.json';
import diagnosticsEn from './diagnostics.en.json';
import diagnosticsDe from './diagnostics.de.json';
import channelsEn from './channels.en.json';
import channelsDe from './channels.de.json';
import modbusEn from './modbus.en.json';
import modbusDe from './modbus.de.json';
import securityEn from './security.en.json';
import securityDe from './security.de.json';
import presetsEn from './presets.en.json';
import presetsDe from './presets.de.json';
import fieldsEn from './fields.en.json';
import fieldsDe from './fields.de.json';
import serverMessagesDe from './server-messages.de.json';
import panelEn from './panel.en.json';
import panelDe from './panel.de.json';
import networkChangeEn from './network-change.en.json';
import networkChangeDe from './network-change.de.json';
import deviceUiEn from './device-ui.en.json';
import deviceUiDe from './device-ui.de.json';

// Legacy API message IDs are English strings. Translate known IDs without
// changing persisted diagnostics or the wire contract. Unknown text stays literal.
const serverMessagesEn = Object.fromEntries(Object.keys(serverMessagesDe).map((message) => [message, message]));

serverMessagesEn[
  'Managed SSH provisioning failed. Use the audited recovery action for the generated root credential before retrying cleanup.'
] = 'Managed SSH access could not be set up. The previous attempt did not save the underlying cause.';

serverMessagesEn[
  'Managed SSH cutover needs recovery. The independent watchdog restores prior SSH policy unless commit was verified.'
] =
  'Secure update access could not be confirmed. Automatic rollback on the CC100 restores the previous SSH access settings if the server has not confirmed the change.';

// Recognize only templates emitted by our legacy API. Captured identifiers and
// values remain data; the surrounding message follows the core language.
const serverMessagePatterns: {
  pattern: RegExp;
  key: string;
  parameters: string[];
  referenceParameter?: string;
}[] = [
  {
    pattern:
      /^Automatic SSH setup failed \((status|audit|ownership|proof|recovery_login|key_commit|acceptance|cutover|policy|root_login|boot|reboot|confirmation|rollback)\)\. (.+)$/,
    key: 'Automatic SSH setup failed ({{stage}}). {{reason}}',
    parameters: ['stage', 'reason'],
  },
  {
    pattern:
      /^Installation cleanup failed \((busy|authentication|identity|ownership|filesystem|runtime|timeout|transport)\)\. (.+) Runtime cleanup completed; retry cleanup to finish controller preparation and credential revocation\.$/,
    key: 'Installation cleanup failed ({{stage}}). {{reason}} Runtime cleanup completed; retry cleanup to finish controller preparation and credential revocation.',
    parameters: ['stage', 'reason'],
  },
  {
    pattern:
      /^Installation cleanup failed \((busy|authentication|identity|ownership|filesystem|runtime|timeout|transport)\)\. (.+)$/,
    key: 'Installation cleanup failed ({{stage}}). {{reason}}',
    parameters: ['stage', 'reason'],
  },
  {
    pattern:
      /^Managed SSH setup failed \((tools|accounts|policy|peer|filesystem|account|key|helper|password|proof|root|commit)\)\. (.+)$/,
    key: 'Managed SSH setup failed ({{stage}}). {{reason}}',
    parameters: ['stage', 'reason'],
  },
  {
    pattern: /^Uploading runtime bundle: (\d+(?:\.\d+)?)%\.$/,
    key: 'Uploading runtime bundle: {{percent}}%.',
    parameters: ['percent'],
  },
  {
    pattern: /^Manual credential revocation is required: (.+)$/,
    key: 'Manual credential revocation is required: {{instructions}}',
    parameters: ['instructions'],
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
  {
    pattern:
      /^Runtime delivery failed: (remote-exit|local-timeout|operation-aborted), SSH exit (unknown|\d+), (\d+)s elapsed\. (.+)\. Use reviewed recovery before retrying\.$/,
    key: 'Runtime delivery failed: {{termination}}, SSH exit {{code}}, {{seconds}}s elapsed. {{reason}}. Use reviewed recovery before retrying.',
    parameters: ['termination', 'code', 'seconds', 'reason'],
  },
  { pattern: /^(.+) must be an (array|object)$/, key: '{{path}} must be an {{type}}', parameters: ['path', 'type'] },
  {
    pattern: /^(logical channel|physical point) (.*) does not exist in this snapshot$/,
    key: '{{type}} {{id}} does not exist in this snapshot',
    parameters: ['type', 'id'],
    referenceParameter: 'id',
  },
  {
    pattern: /^(D[IO]\d+) requires an (input|output) channel$/,
    key: '{{terminal}} requires an {{direction}} channel',
    parameters: ['terminal', 'direction'],
  },
  {
    pattern: /^configure (pulse|guard|feedback|measurement) settings for this capability$/,
    key: 'configure {{capability}} settings for this capability',
    parameters: ['capability'],
  },
  {
    pattern: /^(.+); controller (.+); application (.+); skew (.+)s; action (.+)\.$/,
    key: '{{result}}; controller {{controller}}; application {{application}}; skew {{skew}}s; action {{action}}.',
    parameters: ['result', 'controller', 'application', 'skew', 'action'],
  },
];

export const wagoTranslations = {
  en: {
    ...serverMessagesEn,
    ...en,
    runtimeManagement: managedRuntimeEn,
    commissioningUI: commissioningEn,
    revisions: revisionsEn,
    artifacts: artifactsEn,
    diagnostics: diagnosticsEn,
    channels: channelsEn,
    modbus: modbusEn,
    security: securityEn,
    presets: presetsEn,
    fields: fieldsEn,
    panel: panelEn,
    networkChange: networkChangeEn,
    deviceUi: deviceUiEn,
  },
  de: {
    ...serverMessagesDe,
    ...de,
    runtimeManagement: managedRuntimeDe,
    commissioningUI: commissioningDe,
    revisions: revisionsDe,
    artifacts: artifactsDe,
    diagnostics: diagnosticsDe,
    channels: channelsDe,
    modbus: modbusDe,
    security: securityDe,
    presets: presetsDe,
    fields: fieldsDe,
    panel: panelDe,
    networkChange: networkChangeDe,
    deviceUi: deviceUiDe,
  },
};

export const useWagoTranslations = () => {
  const translations = useTranslations(wagoTranslations);
  const translateBackendMessage = (message: string | null | undefined, referenceNames?: Record<string, string>) => {
    if (!message) return '';
    for (const { pattern, key, parameters, referenceParameter } of serverMessagePatterns) {
      const match = message.match(pattern);
      if (!match) continue;
      const data = Object.fromEntries(
        parameters.map((parameter, index) => {
          const value = match[index + 1];
          const label = ['type', 'direction', 'capability', 'result', 'action', 'termination', 'reason'].includes(
            parameter,
          );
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
