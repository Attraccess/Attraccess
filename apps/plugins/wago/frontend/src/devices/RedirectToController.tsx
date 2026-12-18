import { Navigate, useParams } from 'react-router-dom';

/** The pages of the plugin moved into the device pages of Attraccess; old links and bookmarks lead there. */
export function RedirectToController({ tab }: { tab: 'configuration' | 'history' }) {
  const { controllerId } = useParams<{ controllerId: string }>();
  return <Navigate replace to={`/devices/wago/${controllerId}/${tab}`} />;
}
