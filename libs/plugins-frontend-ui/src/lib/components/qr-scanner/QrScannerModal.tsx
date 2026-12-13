import { ModalBody, ModalCloseTrigger, ModalHeader, ModalHeading } from '@heroui/react';
import { StandardModal } from '../StandardModal';
import { QrScanner, type QrScannerProps } from './QrScanner';

interface Props extends QrScannerProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: string;
}

/** The `QrScanner` in a dialog, which closes itself after a usable code. The camera runs only while it is open. */
export function QrScannerModal({ isOpen, onOpenChange, title, onScan, ...scanner }: Readonly<Props>) {
  return (
    <StandardModal isOpen={isOpen} onOpenChange={onOpenChange} size="lg" data-cy="qr-scanner-modal">
      <ModalCloseTrigger />
      <ModalHeader>
        <ModalHeading>{title}</ModalHeading>
      </ModalHeader>
      <ModalBody>
        <QrScanner
          {...scanner}
          onScan={(text) => {
            // Dismissed in the moment a code was found, while the dialog still fades out.
            if (!isOpen) return;
            onOpenChange(false);
            onScan(text);
          }}
        />
      </ModalBody>
    </StandardModal>
  );
}
