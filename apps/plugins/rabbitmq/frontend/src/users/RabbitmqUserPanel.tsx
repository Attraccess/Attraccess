// RabbitMQ user-management panel for the MQTT server detail slot (ATT-522).
//
// Appears below the status panel for MQTT servers detected as RabbitMQ brokers
// with working management credentials. Lists the broker's users with their
// tags and per-vhost permissions, and offers create / edit / permission /
// delete actions. All operations go through the plugin backend, which talks to
// the RabbitMQ management HTTP API with the MQTT server's credentials.
import { StatusAlert, TableDataLoadingIndicator, type TranslationMessage } from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDetection } from '../detection/detection';
import { useRabbitmqTranslations } from '../i18n';
import { RabbitmqPermissionsModal } from './permissions/RabbitmqPermissionsModal';
import { RabbitmqUserFormModal } from './RabbitmqUserFormModal';
import { RabbitmqUserPanelCardHeader } from './RabbitmqUserPanelCardHeader';
import { RabbitmqUserTable } from './RabbitmqUserTable';
import { errorTitle } from './errorTitle';
import { deleteUser, fetchUsers, type RabbitmqPermission, type RabbitmqUser, type RabbitmqUserList } from './users-api';

export function RabbitmqUserPanel({ mqttServerId, canManage = false }: { mqttServerId: number; canManage?: boolean }) {
  const { t, tMessage } = useRabbitmqTranslations();
  const { result } = useDetection(mqttServerId);

  const [data, setData] = useState<RabbitmqUserList | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | TranslationMessage | null>(null);

  // Modal state. `formUser` doubles as the mode flag (null = create).
  const [formOpen, setFormOpen] = useState(false);
  const [formUser, setFormUser] = useState<RabbitmqUser | null>(null);
  const [permissionsUser, setPermissionsUser] = useState<RabbitmqUser | null>(null);

  // The panel can unmount while a fetch is in flight (navigation away) — drop
  // the result instead of calling setState on an unmounted component.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Only the newest load counts: an older one may have read the broker before the last change.
  const latestLoad = useRef(0);
  const reload = useCallback(async () => {
    const load = ++latestLoad.current;
    const isLatest = () => mounted.current && load === latestLoad.current;
    setLoading(true);
    setLoadError(null);
    try {
      const list = await fetchUsers(mqttServerId);
      if (isLatest()) {
        setData(list);
      }
    } catch (err) {
      if (isLatest()) {
        setLoadError(err instanceof Error ? err.message : { key: 'users.loadError' });
      }
    } finally {
      if (isLatest()) {
        setLoading(false);
      }
    }
  }, [mqttServerId]);

  // Known at once, not only after the reload: the permissions modal may be opened again before it is done.
  const onPermissionSaved = useCallback(
    (userName: string, vhost: string, permission: RabbitmqPermission | null) => {
      setData(
        (current) =>
          current && {
            ...current,
            users: current.users.map((user) => {
              if (user.name !== userName) return user;
              const known = user.permissions.some((entry) => entry.vhost === vhost);
              const permissions = user.permissions.flatMap((entry) =>
                entry.vhost === vhost ? (permission ?? []) : entry,
              );
              return { ...user, permissions: permission && !known ? [...permissions, permission] : permissions };
            }),
          },
      );
      void reload();
    },
    [reload],
  );

  const manageable = result?.isRabbitMQ === true && result.authOk;

  useEffect(() => {
    if (manageable) {
      void reload();
    }
  }, [manageable, reload]);

  // Render nothing unless the server is positively detected as RabbitMQ with
  // working management credentials — the status panel already explains
  // detection / auth problems.
  if (!manageable) {
    return null;
  }
  return (
    <Card
      data-cy={`rabbitmq-user-panel-${mqttServerId}`}
      className="rmq:w-full rmq:border rmq:border-default-200 rmq:dark:border-default-100"
    >
      <RabbitmqUserPanelCardHeader
        reload={reload}
        loading={loading}
        mqttServerId={mqttServerId}
        onCreate={() => {
          setFormUser(null);
          setFormOpen(true);
        }}
        canManage={canManage}
      />
      <Card.Content className="rmq:flex rmq:flex-col rmq:gap-3">
        {loadError && (
          <StatusAlert
            status="danger"
            title={errorTitle(loadError, t('users.loadError'))}
            data-cy="rabbitmq-user-panel-error-alert"
          >
            {tMessage(loadError)}
          </StatusAlert>
        )}

        {!data && !loadError && (
          <div data-cy="rabbitmq-user-panel-loading-spinner">
            <TableDataLoadingIndicator />
          </div>
        )}

        {data && (
          <RabbitmqUserTable
            users={data.users}
            canManage={canManage}
            onEdit={(user) => {
              setFormUser(user);
              setFormOpen(true);
            }}
            onPermissions={setPermissionsUser}
            onDelete={async (user) => {
              await deleteUser(mqttServerId, user.name);
              void reload();
            }}
          />
        )}
      </Card.Content>

      <RabbitmqUserFormModal
        mqttServerId={mqttServerId}
        isOpen={formOpen}
        user={formUser}
        vhosts={data?.vhosts ?? []}
        existingUsernames={data?.users.map((user) => user.name)}
        onClose={() => setFormOpen(false)}
        onSaved={() => void reload()}
      />

      <RabbitmqPermissionsModal
        mqttServerId={mqttServerId}
        isOpen={permissionsUser !== null}
        user={permissionsUser}
        vhosts={data?.vhosts ?? []}
        onClose={() => setPermissionsUser(null)}
        onSaved={onPermissionSaved}
      />
    </Card>
  );
}
