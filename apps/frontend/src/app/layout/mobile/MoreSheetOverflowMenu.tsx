import {
  Description,
  Dropdown,
  DropdownItem,
  DropdownItemIndicator,
  DropdownMenu,
  DropdownPopover,
  DropdownSection,
  DropdownTrigger,
  Header,
  Label,
  Separator,
} from '@heroui/react';
import { buttonVariants } from '@heroui/styles';
import { DownloadIcon, EllipsisIcon, LogOutIcon } from 'lucide-react';
import {
  ConfirmableButton,
  nextMotionSetting,
  useMotionLevel,
  useTranslations,
  type Language,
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

const languages: Language[] = ['en', 'de'];
/** Rows are tapped repeatedly while cycling, so they get the 44px touch target of the sheet's footer. */
const rowClassName = 'min-h-11';
/** The check indicator sits absolutely in the icon column; `ps-9` lines the label up with the icon rows' labels. */
const languageRowClassName = 'min-h-11 ps-9';

/**
 * The sheet's settings and rarer account actions: design, motion and language, each labelled with its current value,
 * then "Install app" where the browser offers it, and "Log out everywhere". Design and motion move to their next
 * value and keep the menu open, so the user can tap through the values. Installing closes the sheet first
 * (`onClose`), as it may open its own dialog. The "log out everywhere" confirmation opens in the `ConfirmableHost` of
 * `MobileNavigation`: the sheet closes when another dialog opens, so a host inside it would close the confirmation
 * with it.
 */
export function MoreSheetOverflowMenu({ onClose }: { onClose: () => void }) {
  const { t, language, setLanguage } = useTranslations({ en, de });
  const {
    logoutEverywhere,
    logoutPending,
    canLogoutEverywhere,
    logoutUnavailableReason,
    logoutEverywhereLabel,
    logoutEverywhereConfirmTitle,
    logoutEverywhereConfirmMessage,
    logoutProviderNotice,
  } = useAuth();
  const installApp = useInstallApp();
  const offersCentralLogout = useOffersCentralLogout();
  const { theme, setTheme, win98Unlocked } = useAppTheme();
  const { setting: motion, setSetting: setMotion } = useMotionLevel();
  const ThemeIcon = themeIcons[theme];
  const MotionIcon = motionIcons[motion];
  const designLabel = t('design', { variant: t(`designVariants.${theme}`) });
  const motionLabel = t('motion', { variant: t(`motionVariants.${motion}`) });

  return (
    <Dropdown>
      <DropdownTrigger
        aria-label={t('moreOptions')}
        className={`${buttonVariants({ variant: 'ghost', isIconOnly: true })} !inline-flex size-[44px] shrink-0 items-center justify-center`}
        data-cy="mobile-overflow-button"
      >
        <EllipsisIcon className="size-5" />
      </DropdownTrigger>
      <DropdownPopover placement="top end" className="max-w-[min(20rem,calc(100vw-1.5rem))]">
        <DropdownMenu
          aria-label={t('moreOptions')}
          onAction={(key) => {
            if (key === 'install-app') {
              onClose();
              installApp.install();
            }
          }}
        >
          <DropdownSection id="appearance" aria-label={t('appearance')}>
            <DropdownItem
              id="theme"
              className={rowClassName}
              textValue={designLabel}
              shouldCloseOnSelect={false}
              onAction={() => setTheme(nextTheme(theme, win98Unlocked))}
              data-cy="mobile-theme-item"
            >
              <ThemeIcon className="size-4 shrink-0" />
              <Label>{designLabel}</Label>
            </DropdownItem>
            <DropdownItem
              id="motion"
              className={rowClassName}
              textValue={motionLabel}
              shouldCloseOnSelect={false}
              onAction={() => setMotion(nextMotionSetting(motion))}
              data-cy="mobile-motion-item"
            >
              <MotionIcon className="size-4 shrink-0" />
              <Label>{motionLabel}</Label>
            </DropdownItem>
          </DropdownSection>
          <DropdownSection
            id="language"
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[`language-${language}`]}
            onSelectionChange={(keys) => {
              if (keys === 'all') return;
              const picked = languages.find((code) => keys.has(`language-${code}`));
              if (picked) setLanguage(picked);
            }}
          >
            <Header>{t('language')}</Header>
            {languages.map((code) => (
              <DropdownItem
                key={code}
                id={`language-${code}`}
                className={languageRowClassName}
                textValue={t(`languages.${code}`)}
                data-cy={`mobile-language-${code}`}
              >
                <DropdownItemIndicator />
                <Label>{t(`languages.${code}`)}</Label>
              </DropdownItem>
            ))}
          </DropdownSection>
          {/* Both rows are optional; without them there is no separator either. */}
          {installApp.mode || offersCentralLogout ? (
            <>
              <Separator />
              <DropdownSection id="account" aria-label={t('account')}>
                {installApp.mode ? (
                  <DropdownItem
                    id="install-app"
                    className={rowClassName}
                    textValue={t('installApp')}
                    data-cy="mobile-install-app"
                  >
                    <DownloadIcon className="size-4 shrink-0" />
                    <Label>{t('installApp')}</Label>
                  </DropdownItem>
                ) : null}
                {offersCentralLogout ? (
                  <ConfirmableButton
                    key="logout-everywhere"
                    status="warning"
                    label={logoutEverywhereLabel}
                    onConfirm={logoutEverywhere}
                    confirm={{ title: logoutEverywhereConfirmTitle, message: logoutEverywhereConfirmMessage }}
                    renderActivator={(open) => (
                      <DropdownItem
                        id="logout-everywhere"
                        className={rowClassName}
                        textValue={logoutEverywhereLabel}
                        isDisabled={logoutPending || !canLogoutEverywhere}
                        onAction={open}
                        data-cy="mobile-logout-everywhere-button"
                      >
                        <LogOutIcon className="size-4 shrink-0" />
                        <div className="flex min-w-0 flex-col gap-1">
                          <Label>{logoutEverywhereLabel}</Label>
                          <Description>
                            {canLogoutEverywhere ? logoutProviderNotice : logoutUnavailableReason}
                          </Description>
                        </div>
                      </DropdownItem>
                    )}
                  />
                ) : null}
              </DropdownSection>
            </>
          ) : null}
        </DropdownMenu>
      </DropdownPopover>
    </Dropdown>
  );
}
