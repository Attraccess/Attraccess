import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useWagoTranslations } from '../../i18n';

/** The wizard's request failures; server texts are translated like every other backend message. */
export function CommissioningErrors({ errorMessages }: { errorMessages: string[] }) {
  const { tBackendMessage } = useWagoTranslations();
  return (
    <>
      {errorMessages.map((message, index) => (
        // The list is derived from a fixed set of mutations, so the position is stable.
        <StatusAlert key={index} status="danger">
          {tBackendMessage(message)}
        </StatusAlert>
      ))}
    </>
  );
}
