import { StatusAlert } from '@attraccess/plugins-frontend-ui';

/** Why something did not work, as the server said it. */
export function ErrorAlert({ error }: { error: Error | null | undefined }) {
  if (!error) return null;
  return (
    <StatusAlert status="danger" role="alert">
      {error.message}
    </StatusAlert>
  );
}
