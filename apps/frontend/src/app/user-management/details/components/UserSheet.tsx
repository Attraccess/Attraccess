import type { ReactNode } from 'react';
import { DrawerBody, DrawerCloseTrigger, DrawerFooter, DrawerHandle, DrawerHeader, DrawerHeading } from '@heroui/react';
import { StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useMinWidth } from '../../../../hooks/useIsDesktop';
import en from '../en.json';
import de from '../de.json';

interface UserSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Room for two columns next to each other. */
  isWide?: boolean;
}

/** The drawer of the user page: docked to the right, and a bottom sheet on phones. */
export function UserSheet({ isOpen, onClose, title, children, footer, isWide }: Readonly<UserSheetProps>) {
  const { t } = useTranslations({ en, de });
  const isPhone = !useMinWidth(768);
  const sideWidth = isWide ? 'w-[56rem] max-w-full md:max-w-4xl!' : 'w-[28rem] max-w-full';

  return (
    <StandardDrawer
      isOpen={isOpen}
      onOpenChange={(open) => !open && onClose()}
      contentProps={{ placement: isPhone ? 'bottom' : 'right' }}
      dialogProps={{ className: isPhone ? 'max-h-[85dvh]' : sideWidth }}
    >
      {isPhone ? <DrawerHandle /> : null}
      <DrawerCloseTrigger aria-label={t('close')} />
      <DrawerHeader>
        <DrawerHeading className="pr-8 wrap-anywhere">{title}</DrawerHeading>
      </DrawerHeader>
      <DrawerBody>{children}</DrawerBody>
      {footer ? <DrawerFooter>{footer}</DrawerFooter> : null}
    </StandardDrawer>
  );
}
