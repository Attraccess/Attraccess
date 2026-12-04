import {
  Description,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownTrigger,
  Label,
} from '@heroui/react';
import { buttonVariants } from '@heroui/styles';
import { DownloadIcon, EllipsisIcon, LogOutIcon } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useAuth } from '../../../hooks/useAuth';
import { useInstallApp } from '../../../pwa-install';
import de from '../sidebar.de.json';
import en from '../sidebar.en.json';

/**
 * The rarer account actions: "Log out everywhere" and, where the browser offers it, "Install app". Both close the
 * sheet first (`onClose`): logging out may stay on the same page, and installing may open its own dialog.
 */
export function MoreSheetOverflowMenu({ onClose }: { onClose: () => void }) {
  const { t } = useTranslations({ en, de });
  const {
    logoutEverywhere,
    logoutPending,
    canLogoutEverywhere,
    logoutUnavailableReason,
    logoutEverywhereLabel,
    logoutProviderNotice,
  } = useAuth();
  const installApp = useInstallApp();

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
            onClose();
            if (key === 'logout-everywhere') logoutEverywhere();
            if (key === 'install-app') installApp.install();
          }}
        >
          <DropdownItem
            id="logout-everywhere"
            textValue={logoutEverywhereLabel}
            isDisabled={logoutPending || !canLogoutEverywhere}
            data-cy="mobile-logout-everywhere-button"
          >
            <LogOutIcon className="size-4 shrink-0" />
            <div className="flex min-w-0 flex-col gap-1">
              <Label>{logoutEverywhereLabel}</Label>
              <Description>{canLogoutEverywhere ? logoutProviderNotice : logoutUnavailableReason}</Description>
            </div>
          </DropdownItem>
          {installApp.mode && (
            <DropdownItem id="install-app" textValue={t('installApp')} data-cy="mobile-install-app">
              <DownloadIcon className="size-4 shrink-0" />
              <Label>{t('installApp')}</Label>
            </DropdownItem>
          )}
        </DropdownMenu>
      </DropdownPopover>
    </Dropdown>
  );
}
