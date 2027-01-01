import { useMemo } from 'react';
import { useResourceIntroducersIsIntroducer, useCanManageMaintenance } from '@attraccess/react-query-client';
import { useAuth } from '../../../../hooks/useAuth';
import { useModuleLicense } from '../../../../components/licenseRefusal/useModuleLicense';

export type ResourceTabKey = 'overview' | 'history' | 'people' | 'maintenance' | 'settings';

export interface ResourceTabDescriptor {
  key: ResourceTabKey;
  path: string;
  translationKey: string;
}

export function useResourceTabs(resourceId: number): {
  tabs: ResourceTabDescriptor[];
  canUpdateResources: boolean;
  canManageAccess: boolean;
  isIntroducer: boolean;
  canManageMaintenance: boolean;
} {
  const { hasPermission, user } = useAuth();
  const canUpdateResources = hasPermission('resources.update');
  const canManageAccess = hasPermission('resources.access.manage');

  const { data: introducerData } = useResourceIntroducersIsIntroducer(
    { path: { resourceId, userId: user?.id as number }, query: { includeGroups: true } },
    undefined,
    { enabled: !!user?.id },
  );
  const isIntroducer = !!introducerData?.isIntroducer;

  const { data: maintenancePermissions } = useCanManageMaintenance({ path: { resourceId } });
  const canManageMaintenance = !!maintenancePermissions?.canManage;
  const hasMaintenance = useModuleLicense('maintenance').status === 'licensed';

  const tabs = useMemo<ResourceTabDescriptor[]>(() => {
    const list: ResourceTabDescriptor[] = [
      { key: 'overview', path: '', translationKey: 'tabs.overview' },
      { key: 'history', path: 'history', translationKey: 'tabs.history' },
    ];

    if (isIntroducer || canManageAccess || canUpdateResources) {
      list.push({ key: 'people', path: 'people', translationKey: 'tabs.people' });
    }
    if (canManageMaintenance && hasMaintenance) {
      list.push({ key: 'maintenance', path: 'maintenance', translationKey: 'tabs.maintenance' });
    }
    if (canUpdateResources) {
      list.push({ key: 'settings', path: 'settings', translationKey: 'tabs.settings' });
    }
    return list;
  }, [isIntroducer, canManageAccess, canUpdateResources, canManageMaintenance, hasMaintenance]);

  return { tabs, canUpdateResources, canManageAccess, isIntroducer, canManageMaintenance };
}
