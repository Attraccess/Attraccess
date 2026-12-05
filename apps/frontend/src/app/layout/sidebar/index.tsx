import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Button, Separator } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Logo } from '../../../components/logo/index';
import de from '../sidebar.de.json';
import en from '../sidebar.en.json';
import { HelpfulLinks } from './HelpfulLinks';
import { SettingsMenu } from './SettingsMenu';
import { SidebarNavigation } from './SidebarNavigation';

export interface SidebarProps {
  isCollapsed: boolean;
  toggleCollapsed: () => void;
}

/** The desktop navigation; below md the layout shows the mobile bars instead. */
export function Sidebar({ isCollapsed, toggleCollapsed }: SidebarProps) {
  const { t } = useTranslations({ en, de });

  return (
    <aside
      data-sidebar={isCollapsed ? 'collapsed' : 'expanded'}
      className={`relative z-50 ${isCollapsed ? 'w-16' : 'w-64'} bg-surface border-r border-separator border-t-4 border-t-accent transition-[width] duration-300 ease-in-out flex flex-col`}
    >
      {/* Sidebar Header */}
      <div className={`flex items-center h-16 ${isCollapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
        {!isCollapsed && <Logo data-cy="sidebar-home-link" />}

        <Button
          variant="ghost"
          aria-label={isCollapsed ? t('expandSidebar') : t('collapseSidebar')}
          isIconOnly
          onPress={toggleCollapsed}
          data-cy="sidebar-collapse-button"
        >
          {isCollapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
        </Button>
      </div>

      <Separator />

      <SidebarNavigation isCollapsed={isCollapsed} />

      <HelpfulLinks isCollapsed={isCollapsed} />
      <Separator />

      {/* User section at bottom */}
      <SettingsMenu isCollapsed={isCollapsed} />
    </aside>
  );
}
