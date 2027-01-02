import { Button, FieldError, Heading, Input, Label, Spinner, TextField } from '@heroui/react';
import { t } from '../translate';

interface Props {
  serverUrl: string;
  connectError: string;
  connecting: boolean;
  registered: boolean;
  connected: boolean;
  disconnecting: boolean;
  onServerUrlChange: (v: string) => void;
  onConnect: () => void;
  onDisconnect?: () => void;
  onChangePin?: () => void;
  onOpenSettings?: () => void;
}

export function UrlStep({
  serverUrl,
  connectError,
  connecting,
  registered,
  connected,
  disconnecting,
  onServerUrlChange,
  onConnect,
  onDisconnect,
  onChangePin,
  onOpenSettings,
}: Props) {
  // Already registered: show status, never a Connect button — re-connecting an
  // existing device would re-register it. To switch servers, Disconnect first.
  if (registered) {
    return (
      <>
        <div>
          <Heading>Attraccess Companion</Heading>
          <p className="text-sm leading-5 text-muted">{serverUrl}</p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: connected ? '#22c55e' : '#f59e0b' }}
          />
          <span>{connected ? t('connection.connected') : t('connection.disconnected')}</span>
        </div>
        {onOpenSettings && (
          <Button variant="secondary" fullWidth onPress={onOpenSettings}>
            {t('connection.settings')}
          </Button>
        )}
        {onChangePin && (
          <Button variant="secondary" fullWidth onPress={onChangePin}>
            {t('connection.changePin')}
          </Button>
        )}
        {onDisconnect && (
          <Button variant="danger" fullWidth isDisabled={disconnecting} onPress={onDisconnect}>
            {disconnecting ? <Spinner /> : t('connection.disconnect')}
          </Button>
        )}
      </>
    );
  }

  return (
    <>
      <div>
        <Heading>Attraccess Companion</Heading>
        <p className="text-sm leading-5 text-muted">{t('connection.intro')}</p>
      </div>
      <TextField value={serverUrl} onChange={onServerUrlChange} type="url" isInvalid={!!connectError} fullWidth>
        <Label>{t('connection.serverUrl')}</Label>
        <Input placeholder="https://attraccess.example.com" />
        <FieldError>{connectError}</FieldError>
      </TextField>
      <Button variant="primary" fullWidth isDisabled={connecting} onPress={onConnect}>
        {connecting ? <Spinner /> : t('connection.connect')}
      </Button>
      {onChangePin && (
        <Button variant="secondary" fullWidth onPress={onChangePin}>
          {t('connection.changePin')}
        </Button>
      )}
    </>
  );
}
