// The management port of one MQTT server, kept by this plugin (ATT-1695). Editable with the manage tier (read-only,
// but readable and focusable, without it); its own Save port button stores it, apart from the page's Save, and
// probes the broker again.
import { Button } from '@attraccess/plugins-frontend-ui';
import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { useEffect, useState } from 'react';
import { useRabbitmqTranslations } from '../i18n';
import { fetchSettings, parseManagementPort, saveManagementPort, type RabbitmqServerSettings } from './settings-api';

export function RabbitmqManagementPortField({
  mqttServerId,
  canManage,
  onSaved,
}: {
  mqttServerId: number;
  canManage: boolean;
  /** The port was saved: probe the broker again. */
  onSaved: () => void;
}) {
  const { t } = useRabbitmqTranslations();
  const [settings, setSettings] = useState<RabbitmqServerSettings | null>(null);
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchSettings(mqttServerId)
      .then((loaded) => {
        if (!active) return;
        setSettings(loaded);
        setInput(loaded.managementPort === null ? '' : String(loaded.managementPort));
      })
      .catch((err: Error) => active && setError(err.message || t('port.loadError')));
    return () => {
      active = false;
    };
  }, [mqttServerId]);

  const parsed = parseManagementPort(input);
  const unchanged = settings !== null && parsed === settings.managementPort;

  const save = async () => {
    if (parsed === undefined) return;
    setSaving(true);
    setError(null);
    try {
      setSettings(await saveManagementPort(mqttServerId, parsed));
      onSaved();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('port.saveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rmq:flex rmq:flex-col rmq:gap-2" data-cy={`rabbitmq-management-port-${mqttServerId}`}>
      <div className="rmq:flex rmq:items-end rmq:gap-2">
        <TextField
          value={input}
          onChange={setInput}
          isInvalid={parsed === undefined}
          isReadOnly={!canManage}
          isDisabled={settings === null}
          className="rmq:flex-1"
        >
          <Label>{t('port.label')}</Label>
          <Input
            type="number"
            min={1}
            max={65535}
            step={1}
            placeholder={settings ? String(settings.defaultManagementPort) : undefined}
            data-cy={`rabbitmq-management-port-input-${mqttServerId}`}
          />
          <Description>
            {t('port.description')}
            {canManage && ` ${t('port.saveHint')}`}
          </Description>
          <FieldError>{t('port.invalid')}</FieldError>
        </TextField>
        {canManage && (
          <Button
            variant="secondary"
            isPending={saving}
            isDisabled={parsed === undefined || unchanged}
            onPress={save}
            data-cy={`rabbitmq-management-port-save-${mqttServerId}`}
          >
            {t('port.save')}
          </Button>
        )}
      </div>
      {error && (
        <p className="rmq:text-sm rmq:text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
