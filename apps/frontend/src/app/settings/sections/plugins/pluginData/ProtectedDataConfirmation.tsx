import { AlertStatusIcon } from '@attraccess/plugins-frontend-ui';
import type { PluginDataSummaryDto } from '@attraccess/react-query-client';
import { Alert, AlertContent, AlertDescription, AlertTitle, Description, Input, Label, TextField } from '@heroui/react';
import { usePluginsTranslations } from '../usePluginsTranslations';

interface Props {
  data: Pick<PluginDataSummaryDto, 'pluginName' | 'protectionReason'>;
  value: string;
  onChange: (value: string) => void;
}

/**
 * Deleting data a plugin declares protected: the plugin's own reason, and a field the administrator must type the
 * plugin name into before the delete is enabled (see {@link isProtectedDataConfirmed}).
 */
export function ProtectedDataConfirmation({ data, value, onChange }: Readonly<Props>) {
  const { t, language } = usePluginsTranslations();
  const pluginName = data.pluginName ?? '';
  const reason = data.protectionReason ? data.protectionReason[language === 'de' ? 'de' : 'en'] : null;
  return (
    <Alert status="danger" data-cy={`plugin-data-protected-${pluginName}`}>
      <AlertStatusIcon status="danger" />
      <AlertContent>
        <AlertTitle>{t('pluginData.protected')}</AlertTitle>
        <AlertDescription>
          {t('pluginData.protectedDescription', { pluginName })} {reason}
        </AlertDescription>
        <TextField value={value} onChange={onChange} className="mt-2">
          <Label>{t('pluginData.confirmLabel', { pluginName })}</Label>
          <Input data-cy={`plugin-data-confirmation-${pluginName}`} autoComplete="off" spellCheck={false} />
          <Description>{t('pluginData.confirmDescription')}</Description>
        </TextField>
      </AlertContent>
    </Alert>
  );
}
