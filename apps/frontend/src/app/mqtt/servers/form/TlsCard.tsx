import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIndicator,
  AlertTitle,
  Description,
  Input,
  Label,
  TextArea,
  TextField,
} from '@heroui/react';
import { AlertTriangleIcon } from 'lucide-react';
import { FormCard } from './FormCard';
import type { MqttServerFormValues } from './serverForm';
import { useEditorTranslations } from './useEditorTranslations';

interface TlsCardProps {
  values: MqttServerFormValues;
  onChange: (patch: Partial<MqttServerFormValues>) => void;
  dataCyPrefix: string;
}

/** CA certificate, certificate hostname and the unsafe skip switch. Only there while the server uses TLS. */
export function TlsCard({ values, onChange, dataCyPrefix }: Readonly<TlsCardProps>) {
  const { t } = useEditorTranslations();
  if (!values.useTls) return null;

  return (
    <FormCard title={t('sections.tls')} data-cy={`${dataCyPrefix}-tls-card`}>
      <TextField value={values.caCert ?? ''} onChange={(caCert) => onChange({ caCert })} className="w-full">
        <Label>{t('fields.caCert')}</Label>
        <TextArea
          name="caCert"
          rows={5}
          className="font-mono text-xs"
          placeholder={t('fields.caCertPlaceholder')}
          data-cy={`${dataCyPrefix}-ca-cert-input`}
        />
        <Description>{t('fields.caCertDescription')}</Description>
      </TextField>

      <TextField
        value={values.tlsServername ?? ''}
        onChange={(tlsServername) => onChange({ tlsServername })}
        className="w-full"
      >
        <Label>{t('fields.tlsServername')}</Label>
        <Input
          name="tlsServername"
          placeholder={t('fields.tlsServernamePlaceholder')}
          data-cy={`${dataCyPrefix}-tls-servername-input`}
        />
        <Description>{t('fields.tlsServernameDescription')}</Description>
      </TextField>

      <LabeledSwitch
        name="tlsInsecure"
        isSelected={!!values.tlsInsecure}
        onChange={(tlsInsecure) => onChange({ tlsInsecure })}
        data-cy={`${dataCyPrefix}-tls-insecure-switch`}
      >
        {t('fields.tlsInsecure')}
      </LabeledSwitch>

      {values.tlsInsecure && (
        <Alert status="danger" data-cy={`${dataCyPrefix}-tls-insecure-warning`}>
          {/* status="danger" only colours the indicator and title, so both are required for the alert to read as a warning. */}
          <AlertIndicator>
            <AlertTriangleIcon size={16} />
          </AlertIndicator>
          <AlertContent>
            <AlertTitle>{t('fields.tlsInsecureWarningTitle')}</AlertTitle>
            <AlertDescription>{t('fields.tlsInsecureWarning')}</AlertDescription>
          </AlertContent>
        </Alert>
      )}
    </FormCard>
  );
}
