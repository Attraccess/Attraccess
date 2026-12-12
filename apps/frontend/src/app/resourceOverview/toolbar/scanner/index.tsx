import { useOverlayState } from '@heroui/react';
import { QrScannerModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import de from './de.json';
import en from './en.json';

interface Props {
  children: (open: () => void) => ReactNode;
}

/** Scans the QR code of a resource, or any other link of this Attraccess, and opens it. */
export function ResourceScanner({ children }: Readonly<Props>) {
  const { isOpen, open, setOpen } = useOverlayState();
  const navigate = useNavigate();
  const { t } = useTranslations({ de, en });

  const findProblem = (text: string) => {
    if (!URL.canParse(text)) return t('problem.unknown');
    return new URL(text).origin === window.location.origin ? null : t('problem.otherAddress');
  };

  return (
    <>
      {children(open)}
      <QrScannerModal
        isOpen={isOpen}
        onOpenChange={setOpen}
        title={t('title')}
        findProblem={findProblem}
        onScan={(text) => {
          const { pathname, search, hash } = new URL(text);
          navigate(pathname + search + hash);
        }}
      />
    </>
  );
}
