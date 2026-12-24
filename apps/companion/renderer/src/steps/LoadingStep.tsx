import { Spinner } from '@heroui/react';
import { t } from '../translate';

export function LoadingStep() {
  return (
    <div className="flex justify-center py-4">
      <Spinner aria-label={t('setup.loading')} />
    </div>
  );
}
