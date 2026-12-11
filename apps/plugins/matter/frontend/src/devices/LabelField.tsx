import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { useId, type ReactNode } from 'react';
import { useMatterTranslations } from '../i18n';
import { labelBytes, labelTooLong, MAX_LABEL_BYTES } from './labelLimits';

/**
 * One NodeLabel input, with the limit the device has. Matter counts that limit in UTF-8 bytes, so the field shows how
 * many of them the name uses. `placeholder` shows a name the part has from elsewhere (a Fixed or User Label) while it
 * has no NodeLabel of its own. `details` sits between the label and the input and joins the field's description (the
 * naming step's "what this part is"): its readable text becomes that description, so hide decorative parts from
 * assistive technology and give it one sentence to read. Used by the name editors and the naming step.
 */
export function LabelField({
  label,
  value,
  onChange,
  help,
  placeholder,
  details,
  dataCy,
}: Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  help?: string;
  placeholder?: string;
  details?: ReactNode;
  dataCy: string;
}>) {
  const { t } = useMatterTranslations();
  const detailsId = useId();
  const count = { count: labelBytes(value.trim()), max: MAX_LABEL_BYTES };
  return (
    <TextField
      value={value}
      onChange={onChange}
      isInvalid={labelTooLong(value)}
      aria-describedby={details ? detailsId : undefined}
      className="mt:w-full"
    >
      <Label>{label}</Label>
      {details && <div id={detailsId}>{details}</div>}
      <Input autoComplete="off" placeholder={placeholder} data-cy={dataCy} />
      <Description data-cy={`${dataCy}-bytes`}>
        {help && `${help} `}
        {t('devices.label.byteCount', count)}
      </Description>
      {/* HeroUI hides the description while the field is invalid, so the error carries the count and the limit. */}
      <FieldError data-cy={`${dataCy}-error`}>{t('devices.validation.length', count)}</FieldError>
    </TextField>
  );
}
