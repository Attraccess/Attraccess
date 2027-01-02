import type { RouteConfig } from '@attraccess/plugins-frontend-sdk';
import { Navigate } from 'react-router-dom';
import { AttractapDiagnosticsPage } from './AttractapDiagnosticsPage/index';
import { AttractapList } from './AttractapList/index';
import { ConnectionHelpPage } from './ConnectionHelp/index';
import { RfidCardList } from './RfidCardList/index';

const PERMISSION = 'resources.update';

export const attractapRoutes: RouteConfig[] = [
  { path: '/attractap', element: <Navigate to="/attractap/nfc-cards" replace />, authRequired: true },
  { path: '/attractap/nfc-cards', element: <RfidCardList />, authRequired: true },
  { path: '/attractap/readers', element: <AttractapList />, authRequired: PERMISSION },
  { path: '/attractap/connection-help', element: <ConnectionHelpPage />, authRequired: PERMISSION },
  {
    path: '/attractap/readers/:readerId/diagnostics',
    element: <AttractapDiagnosticsPage />,
    authRequired: PERMISSION,
  },
];
