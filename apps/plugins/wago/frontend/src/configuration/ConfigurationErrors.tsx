import { useWagoTranslations } from '../i18n';
import type { ConfigurationValidationError, WagoConfigurationSnapshot } from '../api/client';
import { configurationNames, pathLabel } from './model';

export function ConfigurationErrors({
  errors,
  snapshot,
  names,
}: {
  errors: ConfigurationValidationError[];
  snapshot: WagoConfigurationSnapshot;
  names: Record<string, string>;
}) {
  const { t, tBackendMessage, tValidationMessage } = useWagoTranslations();
  const labels = configurationNames(snapshot, names, t, tBackendMessage);
  return (
    <ul>
      {errors.map((error, index) => (
        <li key={error.path + error.code + index}>
          {pathLabel(error.path, snapshot, labels, t)}: {tValidationMessage(error.message, names)}
        </li>
      ))}
    </ul>
  );
}
