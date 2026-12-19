import { Chip } from '@heroui/react';
import { LockIcon } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';

interface RoleSourceChipProps {
  roleKey: string;
  isSystemManaged: boolean;
}

/** System/Custom chip, styled like the source column of the roles table. */
export function RoleSourceChip({ roleKey, isSystemManaged }: RoleSourceChipProps) {
  const { t } = useTranslations({ en, de });
  if (isSystemManaged) {
    return (
      <Chip size="sm" color="default" variant="secondary" data-cy={`user-permission-form-${roleKey}-source`}>
        <LockIcon className="w-3 h-3 mr-1" />
        {t('source.system')}
      </Chip>
    );
  }
  return (
    <Chip size="sm" color="accent" variant="secondary" data-cy={`user-permission-form-${roleKey}-source`}>
      {t('source.custom')}
    </Chip>
  );
}
