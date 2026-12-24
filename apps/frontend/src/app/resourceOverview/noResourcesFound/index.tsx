import { Button } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { PackageOpenIcon, RotateCcwIcon } from 'lucide-react';

import { useAuth } from '../../../hooks/useAuth';
import { CreateResourceButton } from '../createResourceButton';
import de from './de.json';
import en from './en.json';

interface Props {
  hasResources: boolean;
  /** The server narrowed the list to the machines this person may see (machine list visibility). */
  isRestricted?: boolean;
  /** Set when only the filter for the machines this person is introduced to hides the existing ones. */
  onShowAllMachines?: () => void;
  onClearFilterAndSearch: () => void;
  onOpenCreate: () => void;
}

type Variant = 'notIntroduced' | 'filtered' | 'restricted' | 'firstResource' | 'firstResourceNoPermission';

const TEXT_KEYS = {
  notIntroduced: ['notIntroduced.title', 'notIntroduced.description'],
  filtered: ['alert.title', 'alert.description'],
  restricted: ['restricted.title', 'restricted.description'],
  firstResource: ['firstResource.title', 'firstResource.description'],
  firstResourceNoPermission: ['firstResource.title', 'firstResource.noPermission'],
} as const satisfies Record<Variant, readonly [string, string]>;

function variantOf({ hasResources, onShowAllMachines, isRestricted }: Props, canCreateResources: boolean): Variant {
  if (hasResources) return onShowAllMachines ? 'notIntroduced' : 'filtered';
  // People who may add machines are shown how to, whatever the list visibility is.
  if (canCreateResources) return 'firstResource';
  return isRestricted ? 'restricted' : 'firstResourceNoPermission';
}

export function NoResourcesFound(props: Props) {
  const { hasPermission } = useAuth();
  const { t } = useTranslations({ de, en });
  const variant = variantOf(props, hasPermission('resources.create'));
  const [titleKey, descriptionKey] = TEXT_KEYS[variant];
  return (
    <div className="w-full bg-surface border border-separator/40 rounded-3xl shadow-surface px-6 py-12 flex flex-col items-center text-center gap-4">
      <div className="flex items-center justify-center w-16 h-16 rounded-full bg-warning/10 text-warning">
        <PackageOpenIcon className="w-8 h-8" />
      </div>
      <div className="space-y-1 max-w-md">
        <h2 className="text-lg font-semibold text-foreground">{t(titleKey)}</h2>
        <p className="text-sm text-muted">{t(descriptionKey)}</p>
      </div>
      {variant === 'notIntroduced' && (
        <Button variant="primary" onPress={props.onShowAllMachines}>
          {t('notIntroduced.showAll')}
        </Button>
      )}
      {variant === 'filtered' && (
        <Button variant="primary" onPress={props.onClearFilterAndSearch}>
          <RotateCcwIcon className="w-4 h-4" />
          {t('alert.clear')}
        </Button>
      )}
      {variant === 'firstResource' && <CreateResourceButton onOpen={props.onOpenCreate} />}
    </div>
  );
}
