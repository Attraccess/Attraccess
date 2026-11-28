import {
  Accordion,
  AccordionItem,
  AccordionHeading,
  AccordionTrigger,
  AccordionIndicator,
  AccordionPanel,
  AccordionBody,
} from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import de from '../sidebar.de.json';
import en from '../sidebar.en.json';
import { useLocation } from 'react-router-dom';
import { activeSidebarHref } from './activeSidebarHref';
import { CollapsedGroupDropdown } from './CollapsedGroupDropdown';
import { NavLink } from './NavLink';
import { useSidebarEndNavigation } from './useSidebarEndNavigation';

interface HelpfulLinksProps {
  isCollapsed: boolean;
}

export function HelpfulLinks({ isCollapsed }: HelpfulLinksProps) {
  const { t } = useTranslations({ en, de });
  const { sidebarEndGroups, sidebarEndSoloItems } = useSidebarEndNavigation();
  const { pathname } = useLocation();
  const activeHref = activeSidebarHref(
    [...sidebarEndGroups.flatMap((group) => group.items), ...sidebarEndSoloItems]
      .filter((item) => !item.isExternal)
      .map((item) => item.path),
    pathname,
  );

  return (
    <div className="py-4">
      <nav className="px-2 space-y-1">
        {isCollapsed ? (
          sidebarEndGroups.map((group) => (
            <CollapsedGroupDropdown
              key={group.translationKey}
              label={t('endItems.groups.' + group.translationKey + '.label')}
              icon={<group.icon size={16} aria-hidden />}
              data-cy={`sidebar-group-${group.translationKey}`}
              items={group.items.map((item) => ({
                key: item.path,
                path: item.path,
                icon: <item.icon size={16} aria-hidden />,
                label: t('endItems.groups.' + group.translationKey + '.items.' + item.translationKey),
                isExternal: item.isExternal,
              }))}
            />
          ))
        ) : (
          <Accordion>
            {sidebarEndGroups.map((group) => (
              <AccordionItem key={group.translationKey} id={group.translationKey} className="text-sm">
                <AccordionHeading>
                  <AccordionTrigger className="px-2 py-2 text-sm font-normal rounded-md">
                    <span className="flex items-center">
                      <span className="mr-3 flex items-center">
                        <group.icon size={16} aria-hidden />
                      </span>
                      {t('endItems.groups.' + group.translationKey + '.label')}
                    </span>
                    <AccordionIndicator />
                  </AccordionTrigger>
                </AccordionHeading>
                <AccordionPanel>
                  <AccordionBody className="px-0 pt-0 pb-0">
                    {group.items.map((item) => (
                      <NavLink
                        key={item.path}
                        href={item.path}
                        icon={<item.icon size={16} aria-hidden />}
                        label={t('endItems.groups.' + group.translationKey + '.items.' + item.translationKey)}
                        isExternal={item.isExternal}
                        isActive={item.path === activeHref}
                        indent
                      />
                    ))}
                  </AccordionBody>
                </AccordionPanel>
              </AccordionItem>
            ))}
          </Accordion>
        )}
        {sidebarEndSoloItems.map((item) => (
          <NavLink
            key={item.path}
            href={item.path}
            icon={<item.icon size={16} aria-hidden />}
            label={t('endItems.' + item.translationKey)}
            data-cy={`sidebar-nav-${item.path?.replace('/', '')}`}
            isExternal={item.isExternal}
            isActive={item.path === activeHref}
            collapsed={isCollapsed}
          />
        ))}
      </nav>
    </div>
  );
}
