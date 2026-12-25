import { Button, EmptyState, StandardModal, type TranslationMessage } from '@attraccess/plugins-frontend-ui';
import {
  Alert,
  AlertContent,
  AlertDescription,
  Input,
  Label,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalHeading,
  TextField,
} from '@heroui/react';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useRabbitmqTranslations } from '../../i18n';
import type { RabbitmqPermission, RabbitmqUser } from '../users-api';
import { DEFAULT_MQTT_PERMISSIONS, clearPermissions, setPermissions } from '../users-api';

export interface PermissionRow extends RabbitmqPermission {
  // Rows added via "Add vhost" don't exist on the broker until saved — their
  // remove button only drops the row locally.
  persisted: boolean;
}

export interface RabbitmqPermissionsModalProps {
  mqttServerId: number;
  isOpen: boolean;
  user: RabbitmqUser | null;
  vhosts: string[];
  onClose: () => void;
  // Called after every successful change so the panel reflects the broker. `permission` is what the vhost has now,
  // or null when its permissions were removed.
  onSaved: (userName: string, vhost: string, permission: RabbitmqPermission | null) => void;
}

export function PermissionEditor({
  row,
  busy,
  onChange,
  onSave,
  onRemove,
}: {
  row: PermissionRow;
  busy: boolean;
  onChange: (next: PermissionRow) => void;
  onSave: () => void;
  onRemove: () => void;
}) {
  const { t } = useRabbitmqTranslations();
  return (
    <div
      className="rmq:flex rmq:flex-col rmq:gap-3 rmq:rounded-lg rmq:border rmq:border-default-200 rmq:dark:border-default-100 rmq:p-3"
      data-cy={`rabbitmq-permissions-row-${row.vhost}`}
    >
      <div className="rmq:flex rmq:items-center rmq:justify-between rmq:gap-2">
        <span className="rmq:text-sm rmq:font-semibold rmq:text-default-700">
          {t('form.vhost')} <code>{row.vhost}</code>
        </span>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={t('permissions.remove', { vhost: row.vhost })}
          onPress={onRemove}
          isDisabled={busy}
          data-cy={`rabbitmq-permissions-remove-button-${row.vhost}`}
        >
          <Trash2Icon className="rmq:w-4 rmq:h-4 rmq:text-danger" />
        </Button>
      </div>

      <div className="rmq:grid rmq:grid-cols-1 rmq:md:grid-cols-3 rmq:gap-3">
        <TextField value={row.configure} onChange={(v) => onChange({ ...row, configure: v })}>
          <Label>{t('permissions.configure')}</Label>
          <Input autoComplete="off" data-cy={`rabbitmq-permissions-configure-input-${row.vhost}`} />
        </TextField>
        <TextField value={row.write} onChange={(v) => onChange({ ...row, write: v })}>
          <Label>{t('permissions.write')}</Label>
          <Input autoComplete="off" data-cy={`rabbitmq-permissions-write-input-${row.vhost}`} />
        </TextField>
        <TextField value={row.read} onChange={(v) => onChange({ ...row, read: v })}>
          <Label>{t('permissions.read')}</Label>
          <Input autoComplete="off" data-cy={`rabbitmq-permissions-read-input-${row.vhost}`} />
        </TextField>
      </div>

      <div className="rmq:flex rmq:flex-wrap rmq:justify-end rmq:gap-2">
        <Button
          size="sm"
          variant="ghost"
          onPress={() => onChange({ ...row, ...DEFAULT_MQTT_PERMISSIONS })}
          isDisabled={busy}
          data-cy={`rabbitmq-permissions-mqtt-defaults-button-${row.vhost}`}
        >
          {t('permissions.defaults')}
        </Button>
        <Button
          size="sm"
          variant="primary"
          onPress={onSave}
          isPending={busy}
          data-cy={`rabbitmq-permissions-save-button-${row.vhost}`}
        >
          {t('common.save')}
        </Button>
      </div>
    </div>
  );
}

export function RabbitmqPermissionsModal({
  mqttServerId,
  isOpen,
  user,
  vhosts,
  onClose,
  onSaved,
}: RabbitmqPermissionsModalProps) {
  const { t, tMessage } = useRabbitmqTranslations();
  const [rows, setRows] = useState<PermissionRow[]>([]);
  const [newVhost, setNewVhost] = useState('');
  const [busyVhost, setBusyVhost] = useState<string | null>(null);
  const [error, setError] = useState<string | TranslationMessage | null>(null);

  // Counts the fillings of the rows, so an answer that arrives after closing or switching the user is recognized.
  const seeding = useRef(0);
  // What they were filled with: a row that differs from it was edited since.
  const seeded = useRef<RabbitmqPermission[]>([]);
  const shownUser = isOpen && user ? `${mqttServerId}/${user.name}` : null;
  const shownUserRef = useRef(shownUser);
  shownUserRef.current = shownUser;

  // Filled when the modal opens or the user changes, not on every reload of the list: saving one row reloads it, and
  // the other rows may hold edits.
  useEffect(() => {
    seeding.current += 1;
    if (!isOpen) {
      return;
    }
    seeded.current = user?.permissions ?? [];
    setRows(seeded.current.map((permission) => ({ ...permission, persisted: true })));
    setNewVhost('');
    setBusyVhost(null);
    setError(null);
  }, [isOpen, mqttServerId, user?.name]);

  if (!user) {
    return null;
  }

  const updateRow = (vhost: string, change: Partial<PermissionRow>) => {
    setRows((current) => current.map((row) => (row.vhost === vhost ? { ...row, ...change } : row)));
  };
  const dropRow = (vhost: string) => setRows((current) => current.filter((row) => row.vhost !== vhost));

  /** The modal was closed and opened again for this user meanwhile: only a row that was not edited since follows. */
  const applyLateAnswer = (vhost: string, now: RabbitmqPermission | null) => {
    const before = seeded.current.find((entry) => entry.vhost === vhost);
    setRows((current) => {
      const row = current.find((entry) => entry.vhost === vhost);
      if (!row) return now ? [...current, { ...now, persisted: true }] : current;
      const edited = row.configure !== before?.configure || row.write !== before?.write || row.read !== before?.read;
      const next = edited ? { ...row, persisted: now !== null } : now && { ...now, persisted: true };
      return current.flatMap((entry) => (entry === row ? (next ?? []) : entry));
    });
  };

  /** Runs one change on the broker, then `applyToRows` when the modal still shows what it was started from. */
  const changeOnBroker = async (
    vhost: string,
    permission: RabbitmqPermission | null,
    change: () => Promise<void>,
    applyToRows: () => void,
    failed: string,
  ) => {
    const startedIn = seeding.current;
    const startedFor = shownUser;
    const isCurrent = () => startedIn === seeding.current;
    const showsSameUser = () => shownUserRef.current === startedFor;
    setBusyVhost(vhost);
    setError(null);
    try {
      await change();
      onSaved(user.name, vhost, permission);
      if (isCurrent()) applyToRows();
      else if (showsSameUser()) applyLateAnswer(vhost, permission);
    } catch (err) {
      if (showsSameUser()) setError(err instanceof Error ? err.message : { key: failed });
    } finally {
      if (isCurrent()) setBusyVhost((busy) => (busy === vhost ? null : busy));
    }
  };

  const saveRow = ({ vhost, configure, write, read }: PermissionRow) => {
    const permission = { vhost, configure, write, read };
    return changeOnBroker(
      vhost,
      permission,
      () => setPermissions(mqttServerId, user.name, permission),
      () => updateRow(vhost, { persisted: true }),
      'permissions.saveError',
    );
  };

  const removeRow = async ({ vhost, persisted }: PermissionRow) => {
    if (!persisted) {
      dropRow(vhost);
      return;
    }
    await changeOnBroker(
      vhost,
      null,
      () => clearPermissions(mqttServerId, user.name, vhost),
      () => dropRow(vhost),
      'permissions.removeError',
    );
  };

  const addVhost = () => {
    const vhost = newVhost.trim();
    if (vhost.length === 0) {
      return;
    }
    if (rows.some((row) => row.vhost === vhost)) {
      setError({ key: 'permissions.duplicate', data: { vhost } });
      return;
    }
    setRows((current) => [...current, { vhost, persisted: false, ...DEFAULT_MQTT_PERMISSIONS }]);
    setNewVhost('');
    setError(null);
  };

  const unusedVhosts = vhosts.filter((vhost) => !rows.some((row) => row.vhost === vhost));

  return (
    <StandardModal
      size="lg"
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      data-cy={`rabbitmq-permissions-modal-${mqttServerId}`}
    >
      <>
        <ModalHeader>
          <ModalHeading>{t('permissions.title', { name: user.name })}</ModalHeading>
        </ModalHeader>
        <ModalBody className="rmq:flex rmq:flex-col rmq:gap-4 rmq:w-full">
          {rows.length === 0 && (
            <div data-cy="rabbitmq-permissions-empty">
              <EmptyState message={t('permissions.empty')} />
            </div>
          )}

          {rows.map((row) => (
            <PermissionEditor
              key={row.vhost}
              row={row}
              busy={busyVhost === row.vhost}
              onChange={(next) => updateRow(row.vhost, next)}
              onSave={() => saveRow(row)}
              onRemove={() => removeRow(row)}
            />
          ))}

          <div className="rmq:flex rmq:items-end rmq:gap-2">
            <TextField value={newVhost} onChange={setNewVhost} className="rmq:flex-1">
              <Label>
                {t('permissions.addVhost')}
                {unusedVhosts.length > 0 ? t('form.available', { vhosts: unusedVhosts.join(', ') }) : ''}
              </Label>
              <Input placeholder="/" autoComplete="off" data-cy="rabbitmq-permissions-add-vhost-input" />
            </TextField>
            <Button
              variant="secondary"
              onPress={addVhost}
              isDisabled={newVhost.trim().length === 0}
              data-cy="rabbitmq-permissions-add-vhost-button"
            >
              <PlusIcon className="rmq:w-4 rmq:h-4" />
              {t('permissions.add')}
            </Button>
          </div>

          {error && (
            <Alert status="danger" data-cy="rabbitmq-permissions-error-alert">
              <AlertContent>
                <AlertDescription>{tMessage(error)}</AlertDescription>
              </AlertContent>
            </Alert>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onPress={onClose} data-cy="rabbitmq-permissions-close-button">
            {t('common.close')}
          </Button>
        </ModalFooter>
      </>
    </StandardModal>
  );
}
