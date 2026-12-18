import { Navigate, useParams } from 'react-router-dom';
import { addDevicePath } from '../shared/devicePaths';

/** The add URLs of before: `/devices/new/:provider/:option` is the add page of the provider. */
export function LegacyAddRedirect() {
  const { provider = '' } = useParams();
  return <Navigate replace to={addDevicePath(provider)} />;
}
