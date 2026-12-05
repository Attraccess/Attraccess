import { Button } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { LockIcon, LockOpenIcon } from 'lucide-react';
import { useState } from 'react';
import { useMatterTranslations } from '../i18n';
import { UnlockTestControlsDialog } from './UnlockTestControlsDialog';

/** Locks and unlocks the test controls of one device page. Locked again on every visit: nothing is stored. */
export function TestControlsLock({
  unlocked,
  onChange,
}: Readonly<{ unlocked: boolean; onChange: (unlocked: boolean) => void }>) {
  const { t } = useMatterTranslations();
  const [asking, setAsking] = useState(false);
  const Icon = unlocked ? LockIcon : LockOpenIcon;
  return (
    <div className="mt:flex mt:flex-wrap mt:items-center mt:gap-2" data-cy="matter-test-lock">
      <Button
        size="sm"
        variant={unlocked ? 'secondary' : 'tertiary'}
        onPress={() => (unlocked ? onChange(false) : setAsking(true))}
        data-cy={unlocked ? 'matter-lock-controls' : 'matter-unlock-controls'}
      >
        <Icon className="mt:h-4 mt:w-4" />
        {t(`devices.commands.${unlocked ? 'lock' : 'unlock'}`)}
      </Button>
      <Chip size="sm" variant="soft" color={unlocked ? 'warning' : 'default'} data-cy="matter-lock-state">
        {t(`devices.commands.${unlocked ? 'unlockedHint' : 'lockedHint'}`)}
      </Chip>
      <UnlockTestControlsDialog isOpen={asking} onClose={() => setAsking(false)} onUnlock={() => onChange(true)} />
    </div>
  );
}
