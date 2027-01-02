import { Button } from '@attraccess/plugins-frontend-ui';
import { CompanionDownloadCard } from './CompanionDownloadCard';
import { CompanionIpadCard } from './CompanionIpadCard';
import { CompanionSetupCard } from './CompanionSetupCard';
import { NewCompanionPcs } from './NewCompanionPcs';
import { useCompanionTranslations } from './useCompanionTranslations';

interface AddCompanionDeviceProps {
  /** The user chose one of the PCs or iPads that registered; its ID. */
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
}

/** The add page of Companion PCs and iPads. The app registers its device by itself, so there is no form: only the app and the steps. */
export function AddCompanionDevice({ onAdded, onCancel }: Readonly<AddCompanionDeviceProps>) {
  const { t } = useCompanionTranslations();
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <CompanionDownloadCard />
        <CompanionSetupCard />
      </div>
      <CompanionIpadCard />
      <NewCompanionPcs onOpen={onAdded} />
      <div className="flex justify-end">
        <Button variant="secondary" onPress={onCancel} data-cy="companion-add-cancel">
          {t('cancel')}
        </Button>
      </div>
    </div>
  );
}
