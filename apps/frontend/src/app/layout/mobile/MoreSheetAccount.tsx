import { Link, useLocation } from 'react-router-dom';
import { Avatar, AvatarFallback, Button } from '@heroui/react';
import { LogOutIcon } from 'lucide-react';
import { getUserInitials, useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatUserDisplayName } from '@attraccess/shared';
import { useAuth } from '../../../hooks/useAuth';
import de from '../sidebar.de.json';
import en from '../sidebar.en.json';
import { MoreSheetOverflowMenu } from './MoreSheetOverflowMenu';

/**
 * The sheet's footer row: the account link, logout, and the ⋯ menu with design, motion, language and the rarer
 * account actions. `onClose` closes the sheet on the way to /account. Logging out needs no close: useAuth counts as
 * signed out as soon as logout starts, so the shell and the sheet go away at once, as the desktop user menu does.
 */
export function MoreSheetAccount({ onClose }: { onClose: () => void }) {
  const { t } = useTranslations({ en, de });
  const { user, logout, logoutPending, logoutPendingLabel } = useAuth();
  const { pathname } = useLocation();

  if (!user) return null;

  return (
    <div className="flex shrink-0 items-center gap-1 border-t border-separator px-2.5 py-1.5">
      <Link
        to="/account"
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg text-foreground no-underline focus-visible:outline-2 focus-visible:outline-focus"
        aria-current={pathname === '/account' ? 'page' : undefined}
        onClick={onClose}
        data-cy="mobile-account-link"
      >
        <Avatar className="size-8 shrink-0">
          <AvatarFallback className="bg-accent text-xs font-bold text-accent-foreground">
            {getUserInitials(user)}
          </AvatarFallback>
        </Avatar>
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-sm">{formatUserDisplayName(user)}</span>
          <span className="block truncate text-[11px] text-muted">{t('accountAndSecurity')}</span>
        </span>
      </Link>
      <Button
        variant="ghost"
        className="min-h-11 shrink-0"
        isDisabled={logoutPending}
        onPress={() => logout()}
        data-cy="mobile-logout-button"
      >
        <LogOutIcon className="size-5" />
        {logoutPending ? logoutPendingLabel : t('logout')}
      </Button>
      <MoreSheetOverflowMenu onClose={onClose} />
    </div>
  );
}
