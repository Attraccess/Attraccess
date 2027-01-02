import { Settings, LogOut, User, Languages, Check, Download } from 'lucide-react';
import { formatUserDisplayName } from '@attraccess/shared';
import {
  Dropdown,
  DropdownTrigger,
  DropdownMenu,
  DropdownItem,
  DropdownPopover,
  Label,
  Description,
} from '@heroui/react';
import { buttonVariants } from '@heroui/styles';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ConfirmableButton,
  ConfirmableHost,
  nextMotionSetting,
  useMotionLevel,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { useAppTheme } from '@attraccess/ui';
import { useAuth } from '../../../hooks/useAuth';
import { useOffersCentralLogout } from '../../../hooks/useOffersCentralLogout';
import { useInstallApp } from '../../../pwa-install';
import { nextTheme } from '../nextTheme';
import { themeIcons } from '../themeIcons';
import { motionIcons } from '../motionIcons';
import de from '../sidebar.de.json';
import en from '../sidebar.en.json';

interface SettingsMenuProps {
  isCollapsed: boolean;
}

export function SettingsMenu({ isCollapsed }: SettingsMenuProps) {
  const {
    logout,
    logoutEverywhere,
    logoutPending,
    canLogoutEverywhere,
    logoutUnavailableReason,
    logoutEverywhereLabel,
    logoutEverywhereConfirmTitle,
    logoutEverywhereConfirmMessage,
    logoutPendingLabel,
    logoutProviderNotice,
    user,
  } = useAuth();
  const { t, language, setLanguage } = useTranslations({ en, de });
  const installApp = useInstallApp();
  const offersCentralLogout = useOffersCentralLogout();
  const navigate = useNavigate();
  const { theme, setTheme, win98Unlocked } = useAppTheme();
  const ThemeIcon = themeIcons[theme];
  const { setting: motion, setSetting: setMotion } = useMotionLevel();
  const MotionIcon = motionIcons[motion];
  const [isSettingsMenuOpen, setIsSettingsMenuOpen] = useState(false);
  const keepSettingsMenuOpen = useRef(false);

  const cycleTheme = () => {
    keepSettingsMenuOpen.current = true;
    setTheme(nextTheme(theme, win98Unlocked));
    window.requestAnimationFrame(() => {
      keepSettingsMenuOpen.current = false;
    });
  };

  const cycleMotion = () => {
    keepSettingsMenuOpen.current = true;
    setMotion(nextMotionSetting(motion));
    window.requestAnimationFrame(() => {
      keepSettingsMenuOpen.current = false;
    });
  };

  const handleSettingsMenuOpenChange = (isOpen: boolean) => {
    if (!isOpen && keepSettingsMenuOpen.current) return;
    setIsSettingsMenuOpen(isOpen);
  };

  return (
    <div className={isCollapsed ? 'p-2' : 'p-4'}>
      {user && (
        <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'justify-between'}`}>
          {!isCollapsed && (
            <div className="flex items-center text-sm">
              <User className="h-4 w-4 mr-2" />
              <span>{formatUserDisplayName(user)}</span>
            </div>
          )}
          {/* The host keeps the "log out everywhere" confirmation open after the menu closes. */}
          <ConfirmableHost>
            <Dropdown
              data-cy="sidebar-settings-dropdown"
              isOpen={isSettingsMenuOpen}
              onOpenChange={handleSettingsMenuOpenChange}
            >
              <DropdownTrigger
                // Not "Settings": that name now belongs to the nav entry two rows up. This menu
                // is language, account and logout.
                aria-label={t('userMenu')}
                data-cy="sidebar-settings-button"
                className={`${buttonVariants({ variant: 'ghost', isIconOnly: true })} !inline-flex items-center justify-center`}
              >
                <Settings className="h-5 w-5" />
              </DropdownTrigger>
              <DropdownPopover className="max-w-xs">
                <DropdownMenu data-cy="sidebar-settings-dropdown-menu">
                  <DropdownItem key="language-label" id="language-label" isDisabled>
                    <Languages className="h-4 w-4" />
                    {t('language')}
                  </DropdownItem>
                  <DropdownItem
                    key="language-en"
                    id="language-en"
                    onAction={() => setLanguage('en')}
                    data-cy="sidebar-language-en"
                  >
                    {t('languages.en')}
                    {language === 'en' ? <Check className="h-4 w-4" /> : null}
                  </DropdownItem>
                  <DropdownItem
                    key="language-de"
                    id="language-de"
                    onAction={() => setLanguage('de')}
                    data-cy="sidebar-language-de"
                  >
                    {t('languages.de')}
                    {language === 'de' ? <Check className="h-4 w-4" /> : null}
                  </DropdownItem>
                  <DropdownItem
                    key="account"
                    id="account"
                    onAction={() => navigate('/account')}
                    data-cy="sidebar-account-button"
                  >
                    <User className="h-4 w-4" />
                    {t('account')}
                  </DropdownItem>
                  <DropdownItem key="theme" id="theme" onAction={cycleTheme} data-cy="sidebar-theme-toggle">
                    <ThemeIcon className="h-4 w-4" />
                    {t('design', { variant: t(`designVariants.${theme}`) })}
                  </DropdownItem>
                  <DropdownItem key="motion" id="motion" onAction={cycleMotion} data-cy="sidebar-motion-toggle">
                    <MotionIcon className="h-4 w-4" />
                    {t('motion', { variant: t(`motionVariants.${motion}`) })}
                  </DropdownItem>
                  {installApp.mode && (
                    <DropdownItem
                      key="install-app"
                      id="install-app"
                      onAction={installApp.install}
                      data-cy="sidebar-install-app"
                    >
                      <Download className="h-4 w-4" />
                      {t('installApp')}
                    </DropdownItem>
                  )}
                  <DropdownItem
                    key="logout"
                    id="logout"
                    isDisabled={logoutPending}
                    onAction={() => logout()}
                    data-cy="sidebar-logout-button"
                  >
                    <LogOut />
                    {logoutPending ? logoutPendingLabel : t('logout')}
                  </DropdownItem>
                  {offersCentralLogout && (
                    <ConfirmableButton
                      key="logout-everywhere"
                      status="warning"
                      label={logoutEverywhereLabel}
                      onConfirm={logoutEverywhere}
                      confirm={{ title: logoutEverywhereConfirmTitle, message: logoutEverywhereConfirmMessage }}
                      renderActivator={(open) => (
                        <DropdownItem
                          key="logout-everywhere"
                          id="logout-everywhere"
                          textValue={logoutEverywhereLabel}
                          isDisabled={logoutPending || !canLogoutEverywhere}
                          onAction={open}
                          data-cy="sidebar-logout-everywhere-button"
                        >
                          <LogOut />
                          <div className="flex min-w-0 flex-col gap-1">
                            <Label>{logoutEverywhereLabel}</Label>
                            <Description>
                              {canLogoutEverywhere ? logoutProviderNotice : logoutUnavailableReason}
                            </Description>
                          </div>
                        </DropdownItem>
                      )}
                    />
                  )}
                </DropdownMenu>
              </DropdownPopover>
            </Dropdown>
          </ConfirmableHost>
        </div>
      )}
    </div>
  );
}
