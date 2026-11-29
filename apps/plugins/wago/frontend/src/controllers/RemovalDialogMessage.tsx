import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { type ReactNode, type Ref, useImperativeHandle, useState } from 'react';
import { useWagoTranslations } from '../i18n';

export interface RemovalDialogMessageHandle {
  showError: (error: string | null) => void;
}

/**
 * Body of a remove or force-delete confirmation. A failed attempt keeps the dialog open, so its error shows
 * here, next to the action that failed. The handle sets it because the dialog may render a copy of the message.
 */
export function RemovalDialogMessage({ children, ref }: { children: ReactNode; ref: Ref<RemovalDialogMessageHandle> }) {
  const { tBackendMessage } = useWagoTranslations();
  const [error, setError] = useState<string | null>(null);
  useImperativeHandle(ref, () => ({ showError: setError }), []);

  return (
    <div className="wg:space-y-4">
      {children}
      {error && (
        <div role="alert">
          <StatusAlert status="danger">{tBackendMessage(error)}</StatusAlert>
        </div>
      )}
    </div>
  );
}
