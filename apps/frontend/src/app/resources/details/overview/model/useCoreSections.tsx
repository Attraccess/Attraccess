import { useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ActivityIcon,
  BookOpenIcon,
  CoinsIcon,
  GaugeIcon,
  HeartPulseIcon,
  PlugIcon,
  Settings2Icon,
  UserIcon,
  UsersIcon,
  WrenchIcon,
} from 'lucide-react';
import { useMemo } from 'react';
import { ResourceDevicesBody } from '../../../../devices/resource/ResourceDevicesBody';
import { useDevicesSection } from '../../../../devices/resource/useDevicesSection';
import { MetersCard } from '../../meters/MetersCard';
import { ResourceBillingInfo } from '../../resourceBillingInfo';
import { ResourceDocsPreviewCard } from '../ResourceDocsPreviewCard';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { MaintenanceBody } from '../sections/MaintenanceBody';
import { PeopleBody } from '../sections/PeopleBody';
import { SettingsBody } from '../sections/SettingsBody';
import { UsageBody } from '../sections/UsageBody';
import { useDocsSection } from '../sections/useDocsSection';
import { useHealthSection } from '../sections/useHealthSection';
import { useMaintenanceSection } from '../sections/useMaintenanceSection';
import { useMetersSection } from '../sections/useMetersSection';
import { usePeopleSection } from '../sections/usePeopleSection';
import { usePricesSection } from '../sections/usePricesSection';
import { useSettingsSection } from '../sections/useSettingsSection';
import { useUsageSection } from '../sections/useUsageSection';
import { useYouSection } from '../sections/useYouSection';
import { YouBody } from '../sections/YouBody';
import type { OverviewSectionDef } from './types';
import type { ResourceViewer } from './useResourceViewer';

const ICON = 'size-4';

/** The built-in sections this viewer may see, in page order. Hidden sections never fetch their data. */
export function useCoreSections(viewer: ResourceViewer): OverviewSectionDef[] {
  const { t } = useTranslations({ en, de });
  const {
    isMachine,
    mayUse,
    canUpdate,
    canManageAccess,
    canManageBilling,
    isIntroducer,
    canManageMaintenance,
    hasBillingModule,
    hasMaintenanceModule,
  } = viewer;

  return useMemo(() => {
    const all: Array<OverviewSectionDef & { show: boolean }> = [
      {
        key: 'docs',
        zone: 'reference',
        title: t('sections.docs'),
        icon: <BookOpenIcon className={ICON} />,
        show: true,
        useSection: useDocsSection,
        render: ({ resourceId }) => <ResourceDocsPreviewCard resourceId={resourceId} headerless />,
      },
      {
        key: 'you',
        zone: 'you',
        title: t('sections.you'),
        icon: <UserIcon className={ICON} />,
        show: mayUse,
        useSection: useYouSection,
        render: ({ resourceId }) => <YouBody resourceId={resourceId} />,
      },
      {
        key: 'health',
        zone: 'health',
        title: t('sections.health'),
        icon: <HeartPulseIcon className={ICON} />,
        show: canManageMaintenance,
        useSection: useHealthSection,
        render: () => null,
      },
      {
        key: 'meters',
        zone: 'manage',
        title: t('sections.meters'),
        icon: <GaugeIcon className={ICON} />,
        show: canUpdate,
        useSection: useMetersSection,
        render: ({ resourceId }) => <MetersCard resourceId={resourceId} headerless />,
      },
      {
        key: 'devices',
        zone: 'manage',
        title: t('sections.devices'),
        icon: <PlugIcon className={ICON} />,
        show: canUpdate,
        useSection: useDevicesSection,
        render: ({ resourceId }) => <ResourceDevicesBody resourceId={resourceId} />,
      },
      {
        key: 'maintenance',
        zone: 'manage',
        title: t('sections.maintenance'),
        icon: <WrenchIcon className={ICON} />,
        show: canManageMaintenance && hasMaintenanceModule,
        useSection: useMaintenanceSection,
        render: ({ resourceId }) => <MaintenanceBody resourceId={resourceId} />,
      },
      {
        key: 'prices',
        zone: 'manage',
        title: t('sections.prices'),
        icon: <CoinsIcon className={ICON} />,
        show: (canUpdate || canManageBilling) && hasBillingModule && isMachine,
        useSection: usePricesSection,
        render: ({ resourceId }) => <ResourceBillingInfo resourceId={resourceId} view="prices" />,
      },
      {
        key: 'people',
        zone: 'manage',
        title: t('sections.people'),
        icon: <UsersIcon className={ICON} />,
        show: isIntroducer || canManageAccess || canUpdate,
        useSection: usePeopleSection,
        render: ({ resourceId }) => <PeopleBody resourceId={resourceId} />,
      },
      {
        key: 'usage',
        zone: 'manage',
        title: t('sections.usage'),
        icon: <ActivityIcon className={ICON} />,
        show: canUpdate || canManageMaintenance,
        useSection: useUsageSection,
        render: ({ resourceId }) => <UsageBody resourceId={resourceId} />,
      },
      {
        key: 'settings',
        zone: 'manage',
        title: t('sections.settings'),
        icon: <Settings2Icon className={ICON} />,
        show: canUpdate,
        useSection: useSettingsSection,
        render: ({ resourceId }) => <SettingsBody resourceId={resourceId} />,
      },
    ];
    return all.filter((section) => section.show).map(({ show: _show, ...section }) => section);
  }, [
    t,
    isMachine,
    mayUse,
    canUpdate,
    canManageAccess,
    canManageBilling,
    isIntroducer,
    canManageMaintenance,
    hasBillingModule,
    hasMaintenanceModule,
  ]);
}
