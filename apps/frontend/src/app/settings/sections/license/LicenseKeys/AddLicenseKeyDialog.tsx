import { StandardModal } from '@attraccess/plugins-frontend-ui';
import { AddLicenseKeyForm } from './AddLicenseKeyForm';

interface AddLicenseKeyDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AddLicenseKeyDialog({ isOpen, onClose }: Readonly<AddLicenseKeyDialogProps>) {
  return (
    <StandardModal isOpen={isOpen} onOpenChange={(open) => !open && onClose()} size="md">
      {/* Mounted only while open: the entered key does not outlive the dialog. */}
      {() => <AddLicenseKeyForm onClose={onClose} />}
    </StandardModal>
  );
}
