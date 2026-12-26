// A printer that shows another certificate than the remembered one: both are shown before the new one is accepted.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ConfirmableButton, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { testPrinter, updatePrinter, type AdminPrinter } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';

const FINGERPRINT = 'pr:font-mono pr:text-xs pr:break-all';

export function CertificateChange({ printer, onSaved }: { printer: AdminPrinter; onSaved: () => void }) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const [shown, setShown] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Asked at the stored address, not at one that is being typed.
  const read = async () => {
    setReading(true);
    setError(null);
    try {
      const { certificate } = await testPrinter({ printerId: printer.id, certificate: null });
      if (certificate) setShown(certificate);
      else setError(t('certificate.unreadable'));
    } catch (failure) {
      setError(errorText(failure, language));
    } finally {
      setReading(false);
    }
  };

  const accept = async (certificate: string) => {
    setError(null);
    try {
      const saved = await updatePrinter(printer.id, { certificate });
      client.setQueryData(['printers', 'admin', printer.id], saved);
      onSaved();
    } catch (failure) {
      // The printer may show yet another one by now: read it again.
      setShown(null);
      setError(errorText(failure, language));
    }
  };

  return (
    <>
      <StatusAlert status="danger" title={t('certificate.title')} data-cy="printers-certificate-changed">
        <div className="pr:flex pr:flex-col pr:items-start pr:gap-2">
          <p>{t('certificate.text')}</p>
          <p>
            {t('certificate.remembered')}
            <br />
            <span className={FINGERPRINT}>{printer.certificate ?? '–'}</span>
          </p>
          {shown && (
            <p>
              {t('certificate.shown')}
              <br />
              <span className={FINGERPRINT}>{shown}</span>
            </p>
          )}
          {shown ? (
            <ConfirmableButton
              label={t('certificate.accept')}
              status="warning"
              confirm={{ title: t('certificate.confirmTitle'), message: t('certificate.confirmText') }}
              onConfirm={() => accept(shown)}
              data-cy="printers-certificate-accept"
            />
          ) : (
            <Button
              variant="secondary"
              onPress={() => void read()}
              isPending={reading}
              data-cy="printers-certificate-read"
            >
              {t('certificate.read')}
            </Button>
          )}
        </div>
      </StatusAlert>
      {error && <StatusAlert role="alert" status="danger" title={error} />}
    </>
  );
}
