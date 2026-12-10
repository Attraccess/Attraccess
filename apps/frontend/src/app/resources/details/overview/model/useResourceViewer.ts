import {
  Resource,
  ResourceType,
  useCanManageMaintenance,
  useGetLicenseInformation,
  useGetOneResourceById,
  useResourceIntroducersIsIntroducer,
  useResourceUsageCanControl,
} from '@attraccess/react-query-client';
import { useAuth } from '../../../../../hooks/useAuth';

export interface ResourceViewer {
  userId?: number;
  resource?: Resource;
  isMachine: boolean;
  canUpdate: boolean;
  canManageAccess: boolean;
  canManageBilling: boolean;
  isIntroducer: boolean;
  canManageMaintenance: boolean;
  mayUse: boolean;
  hasBillingModule: boolean;
  hasMaintenanceModule: boolean;
}

/** What the signed-in user may do with one resource. Shared by the page's header, tabs and sections. */
export function useResourceViewer(resourceId: number): ResourceViewer {
  const { user, hasPermission } = useAuth();
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const { data: introducer } = useResourceIntroducersIsIntroducer(
    { path: { resourceId, userId: user?.id as number }, query: { includeGroups: true } },
    undefined,
    { enabled: !!user?.id },
  );
  const { data: maintenance } = useCanManageMaintenance({ path: { resourceId } });
  const { data: access } = useResourceUsageCanControl({ path: { resourceId } });
  const { data: license } = useGetLicenseInformation();

  const canUpdate = hasPermission('resources.update');
  const isIntroducer = !!introducer?.isIntroducer;

  return {
    userId: user?.id,
    resource,
    isMachine: resource?.type === ResourceType.MACHINE,
    canUpdate,
    canManageAccess: hasPermission('resources.access.manage'),
    canManageBilling: hasPermission('billing.manage'),
    isIntroducer,
    canManageMaintenance: !!maintenance?.canManage,
    mayUse: canUpdate || !!access?.canControl || isIntroducer,
    hasBillingModule: !!license?.modules.includes('billing'),
    hasMaintenanceModule: !!license?.modules.includes('maintenance'),
  };
}
