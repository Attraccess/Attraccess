import type { RouteConfig } from '@attraccess/plugins-frontend-sdk';
import { ResourceSettingsSection } from '../../../settings/ResourceSettingsSection';
import { ResourceFlowEditorPage } from './ResourceFlowEditorPage';
import { ResourceFlowsListPage } from './ResourceFlowsListPage';

/** The flows of a resource: the list in its settings and the editor of each flow. */
export const resourceFlowsRoutes: RouteConfig[] = [
  {
    path: '/resources/:id/flows',
    element: (
      <ResourceSettingsSection topic="flows">
        <ResourceFlowsListPage />
      </ResourceSettingsSection>
    ),
    authRequired: 'resources.update',
  },
  {
    path: '/resources/:id/flows/:flowId',
    element: <ResourceFlowEditorPage />,
    authRequired: 'resources.update',
  },
];
