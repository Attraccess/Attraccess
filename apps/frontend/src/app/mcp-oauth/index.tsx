import { useMemo, useState } from 'react';
import { Alert, AlertContent, AlertDescription, AlertTitle, Skeleton } from '@heroui/react';
import { Button, StatusDialog, useTranslations, useUrlQuery } from '@attraccess/plugins-frontend-ui';
import {
  useApproveMcpOAuthRequest,
  useDenyMcpOAuthRequest,
  useGetMcpOAuthRequest,
} from '@attraccess/react-query-client';
import { UnauthorizedLayout } from '../unauthorized/unauthorized-layout/layout';
import { McpOAuthPermissionChoice } from './McpOAuthPermissionChoice';
import { useRbacCatalogTranslations } from '../../hooks/useRbacCatalogTranslations';
import { useLicensedModules } from '../../components/licenseRefusal/useLicensedModules';
import { useShownPermissions } from '../../components/permissionPicker/useShownPermissions';
import en from './en.json';
import de from './de.json';

type ApiFailure = { status?: number; body?: { error?: unknown } };
type Decision = 'approve' | 'deny';
type Failure = 'expired' | 'generic' | 'disabled' | 'framed';

/** Browsers only let a script close a window that a script opened; otherwise the user lands on the app instead. */
export function leaveThePage() {
  window.close();
  window.location.assign('/');
}

function classify(error: unknown): Failure {
  const failure = error as ApiFailure | undefined;
  if (failure?.status === 404) return failure.body?.error === 'oauth_disabled' ? 'disabled' : 'expired';
  return 'generic';
}

/** A consent page inside a frame could be overlaid to trick the user into clicking Allow. */
function isFramed(): boolean {
  try {
    return window.top !== window.self;
  } catch {
    return true;
  }
}

/**
 * The consent step of the MCP OAuth flow. The API sends the browser here with an opaque `request` id; the route
 * needs a signed-in user, so signed-out users reach the login first and land back on this page afterwards.
 */
export function McpOAuthAuthorizePage() {
  const { t } = useTranslations({ en, de });
  const query = useUrlQuery();
  const requestId = query.get('request');
  const { permissionLabel } = useRbacCatalogTranslations();
  const { isSettled: isLicenseSettled } = useLicensedModules();
  const isShown = useShownPermissions();
  const [decided, setDecided] = useState<Decision | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(() => (isFramed() ? 'framed' : null));
  // Until the user changes it, the selection is what the client asked for, within what the user holds.
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [selectionRejected, setSelectionRejected] = useState(false);

  const consent = useGetMcpOAuthRequest({ path: { requestId: requestId ?? '' } }, undefined, {
    enabled: Boolean(requestId) && failure !== 'framed',
    retry: false,
  });

  const handlers = {
    onSuccess: ({ redirectUrl }: { redirectUrl: string }) => {
      setRedirecting(true);
      window.location.assign(redirectUrl);
    },
    onError: (error: unknown) => {
      setDecided(null);
      // The API refuses a bad selection before it uses up the request: the user can correct it and try again.
      // A refetch drops permissions the user lost in the meantime from the offer and from the selection.
      if ((error as ApiFailure | undefined)?.status === 400) {
        setSelectionRejected(true);
        void consent.refetch();
        return;
      }
      setFailure(classify(error));
    },
  };
  const approve = useApproveMcpOAuthRequest(undefined, handlers);
  const deny = useDenyMcpOAuthRequest(undefined, handlers);

  // Nothing is offered or preselected before the license is known: it decides which permissions are shown.
  const view = isLicenseSettled ? consent.data : undefined;
  // The picker hides the permissions of missing modules, so they must not be approved unseen either.
  const availablePermissions = useMemo(
    () => (view?.availablePermissions ?? []).filter((permission) => isShown(permission.key)),
    [view, isShown],
  );
  // Always within what the user holds now, also after a refetch removed a permission the user had picked.
  const selectedKeys = useMemo(() => {
    const available = new Set(availablePermissions.map((permission) => permission.key));
    return new Set([...(chosen ?? view?.requestedPermissionKeys ?? [])].filter((key) => available.has(key)));
  }, [view, availablePermissions, chosen]);
  const unavailableLabels = useMemo(() => {
    const byKey = new Map((view?.permissions ?? []).map((permission) => [permission.key, permission]));
    return (view?.unavailablePermissions ?? []).map((key) => permissionLabel(byKey.get(key) ?? { key })).join(', ');
  }, [view, permissionLabel]);

  const decide = (decision: Decision) => {
    if (!requestId || decided) return;
    setDecided(decision);
    setSelectionRejected(false);
    if (decision === 'deny') return deny.mutate({ path: { requestId } });
    approve.mutate({ path: { requestId }, body: { permissionKeys: [...selectedKeys].sort() } });
  };

  const problem = !requestId ? 'missing' : (failure ?? (consent.isError ? classify(consent.error) : null));
  if (problem) {
    return (
      <UnauthorizedLayout>
        <StatusDialog
          isOpen
          status="error"
          title={t('error.title')}
          closeLabel={t('error.close')}
          onClose={leaveThePage}
          data-cy="mcp-oauth-error-dialog"
        >
          {t(`error.${problem}`)}
        </StatusDialog>
      </UnauthorizedLayout>
    );
  }

  // Every self-registered client and every redirect to this device deserves a second look; only an
  // operator-registered client returning to a public https address is shown as a plain notice.
  const warn = view ? view.loopbackRedirect || !view.registeredByOperator : false;
  return (
    <UnauthorizedLayout>
      <div className="flex w-full flex-col gap-4" data-cy="mcp-oauth-consent">
        <header className="flex flex-col gap-1">
          <h2 className="break-words text-xl font-semibold">
            {view ? t('title', { client: view.clientName }) : <Skeleton className="h-6 w-64 rounded-md" />}
          </h2>
          <p className="text-sm text-muted">{t('intro')}</p>
        </header>
        <div className="flex flex-col gap-4">
          {!view ? (
            <Skeleton className="h-32 w-full rounded-md" />
          ) : (
            <>
              <Alert status={warn ? 'warning' : 'default'} data-cy="mcp-oauth-redirect-notice">
                <AlertContent>
                  <AlertTitle>{view.loopbackRedirect ? t('loopback.title') : t('external.title')}</AlertTitle>
                  <AlertDescription>
                    {t(view.loopbackRedirect ? 'loopback.message' : 'external.message', { host: view.redirectHost })}
                    {view.registeredByOperator ? null : ` ${t('selfRegistered')}`}
                  </AlertDescription>
                </AlertContent>
              </Alert>

              {view.unavailablePermissions.length > 0 && (
                <Alert status="warning" data-cy="mcp-oauth-unavailable">
                  <AlertContent>
                    <AlertTitle>{t('unavailable.title')}</AlertTitle>
                    <AlertDescription>{t('unavailable.message', { permissions: unavailableLabels })}</AlertDescription>
                  </AlertContent>
                </Alert>
              )}

              <McpOAuthPermissionChoice
                availablePermissions={availablePermissions}
                tools={view.tools}
                selectedKeys={selectedKeys}
                onChange={(keys) => {
                  setChosen(keys);
                  setSelectionRejected(false);
                }}
                requestedAll={view.requestedAll}
                isDisabled={decided !== null || redirecting}
              />

              {selectionRejected && (
                <Alert status="danger" data-cy="mcp-oauth-selection-error">
                  <AlertContent>
                    <AlertDescription>{t('selectionError')}</AlertDescription>
                  </AlertContent>
                </Alert>
              )}

              <p className="text-sm text-muted">{t('notice')}</p>
            </>
          )}
        </div>
        <footer className="flex flex-col items-end gap-2">
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              isDisabled={!view || (decided !== null && decided !== 'deny') || redirecting}
              isPending={decided === 'deny'}
              onPress={() => decide('deny')}
              data-cy="mcp-oauth-deny"
            >
              {t('deny')}
            </Button>
            <Button
              isDisabled={
                !view || selectedKeys.size === 0 || (decided !== null && decided !== 'approve') || redirecting
              }
              isPending={decided === 'approve'}
              onPress={() => decide('approve')}
              data-cy="mcp-oauth-approve"
            >
              {t('approve')}
            </Button>
          </div>
          <p role="status" aria-live="polite" className="text-sm text-muted" data-cy="mcp-oauth-returning">
            {redirecting ? t(decided === 'deny' ? 'returningDenied' : 'returningApproved') : ''}
          </p>
        </footer>
      </div>
    </UnauthorizedLayout>
  );
}

export default McpOAuthAuthorizePage;
