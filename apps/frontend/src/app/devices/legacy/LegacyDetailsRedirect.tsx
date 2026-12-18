import { Navigate, useParams } from 'react-router-dom';
import { devicePath } from '../shared/devicePaths';

/** The address of before: `/devices/:provider/:deviceId/details` is the device page now. */
export function LegacyDetailsRedirect() {
  const { provider = '', deviceId = '' } = useParams();
  return <Navigate replace to={devicePath({ provider, id: deviceId })} />;
}
