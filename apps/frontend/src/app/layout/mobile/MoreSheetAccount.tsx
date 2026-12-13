import { Link, useLocation } from 'react-router-dom';
import { Avatar, AvatarFallback, Button } from '@heroui/react';
import { LogOutIcon } from 'lucide-react';
import { getUserInitials, nextMotionSetting, useMotionLevel, useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatUserDisplayName } from '@attraccess/shared';
import { useAppTheme } from '@attraccess/ui';
import { useAuth } from '../../../hooks/useAuth';
import { nextTheme } from '../nextTheme';
import { themeIcons } from '../themeIcons';
import { motionIcons } from '../motionIcons';
import de from '../sidebar.de.json';
import en from '../sidebar.en.json';
import { MoreSheetOverflowMenu } from './MoreSheetOverflowMenu';

/**
 * The sheet's footer row: the account link, design and language switches, and logout. `onClose` closes the sheet on
 * the way to /account. Logging out needs no close: useAuth counts as signed out as soon as logout starts, so the
 * shell and the sheet go away at once, as the desktop user menu does.
 */
export function MoreSheetAccount({ onClose }: { onClose: () => void }) {
  const { t, language, setLanguage } = useTranslations({ en, de });
  const { user, logout, logoutPending, logoutPendingLabel } = useAuth();
  const { theme, setTheme, win98Unlocked } = useAppTheme();
  const { pathname } = useLocation();
  const ThemeIcon = themeIcons[theme];
  const { setting: motion, setSetting: setMotion } = useMotionLevel();
  const MotionIcon = motionIcons[motion];

  if (!user) return null;

  return (
    <div className="flex shrink-0 items-center border-t border-separator px-2.5 py-1.5">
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
          <span className="block text-[11px] text-muted">{t('accountAndSecurity')}</span>
        </span>
      </Link>
      <Button
        variant="ghost"
        isIconOnly
        className="size-[44px] shrink-0"
        aria-label={t('design', { variant: t(`designVariants.${theme}`) })}
        onPress={() => setTheme(nextTheme(theme, win98Unlocked))}
        data-cy="mobile-theme-toggle"
      >
        <ThemeIcon className="size-5" />
      </Button>
      <Button
        variant="ghost"
        isIconOnly
        className="size-[44px] shrink-0"
        aria-label={t('motion', { variant: t(`motionVariants.${motion}`) })}
        onPress={() => setMotion(nextMotionSetting(motion))}
        data-cy="mobile-motion-toggle"
      >
        <MotionIcon className="size-5" />
      </Button>
      <Button
        variant="ghost"
        isIconOnly
        className="size-[44px] shrink-0 text-xs font-bold"
        aria-label={`${t('language')} (${language.toUpperCase()})`}
        onPress={() => setLanguage(language === 'en' ? 'de' : 'en')}
        data-cy="mobile-language-toggle"
      >
        {language.toUpperCase()}
      </Button>
      <Button
        variant="ghost"
        isIconOnly
        className="size-[44px] shrink-0"
        aria-label={logoutPending ? logoutPendingLabel : t('logout')}
        isDisabled={logoutPending}
        onPress={() => logout()}
        data-cy="mobile-logout-button"
      >
        <LogOutIcon className="size-5" />
      </Button>
      <MoreSheetOverflowMenu onClose={onClose} />
    </div>
  );
}
