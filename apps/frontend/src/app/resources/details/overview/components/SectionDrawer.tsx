import { StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  Button,
  DrawerBody,
  DrawerCloseTrigger,
  DrawerFooter,
  DrawerHandle,
  DrawerHeader,
  DrawerHeading,
} from '@heroui/react';
import { TriangleAlertIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ATTENTION_DRAWER_KEY } from '../model/types';
import { useOverviewSections } from '../model/useOverviewSections';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { AttentionList } from './AttentionList';
import { SectionBody } from './SectionBody';

/** The one drawer of the resource page: a section's full content, or every attention item. */
export function SectionDrawer() {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const { openKey, sections, isPhone, closeSection } = useOverviewSections();
  const isAttention = openKey === ATTENTION_DRAWER_KEY;
  const section = sections.find((candidate) => candidate.key === openKey);
  const link = section?.state.link;

  return (
    <StandardDrawer
      isOpen={isAttention || !!section}
      onOpenChange={(isOpen) => !isOpen && closeSection()}
      contentProps={{ placement: isPhone ? 'bottom' : 'right' }}
      dialogProps={{ className: isPhone ? 'max-h-[85dvh]' : 'w-[28rem] max-w-full' }}
    >
      {isPhone && <DrawerHandle />}
      <DrawerCloseTrigger aria-label={t('close')} />
      <DrawerHeader>
        <DrawerHeading className="flex items-center gap-2 pr-8">
          <span className="text-muted [&_svg]:size-4">
            {isAttention ? <TriangleAlertIcon className="size-4" /> : section?.icon}
          </span>
          {isAttention ? t('attention.title') : section?.title}
        </DrawerHeading>
      </DrawerHeader>
      <DrawerBody className="@container" data-cy="resource-section-drawer">
        {isAttention ? <AttentionList /> : section && <SectionBody key={section.key} section={section} />}
      </DrawerBody>
      {link && (
        <DrawerFooter>
          <Button
            variant="secondary"
            fullWidth
            onPress={() => {
              closeSection();
              navigate(link.href);
            }}
            data-cy="resource-section-drawer-link"
          >
            {link.label}
          </Button>
        </DrawerFooter>
      )}
    </StandardDrawer>
  );
}
