// A number that takes effect when it is entered: typing "1" of "150" must not resize anything yet.
import { useState } from 'react';
import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { usePrinterTranslations } from '../i18n';

export function NumberInput({
  label,
  value,
  onCommit,
  isDisabled,
  description,
  refusal,
}: {
  label: string;
  value: number;
  /** False refuses the number: it stays in the field, marked, and `refusal` says why. */
  onCommit: (value: number) => boolean | void;
  refusal?: string;
  isDisabled?: boolean;
  description?: string;
}) {
  const { language } = usePrinterTranslations();
  const [text, setText] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const commit = () => {
    if (text === null) return;
    const parsed = Number(text.replace(',', '.'));
    const given = text.trim() !== '' && Number.isFinite(parsed);
    if (given && onCommit(parsed) === false) return setRefused(true);
    setRefused(false);
    setText(null);
  };
  return (
    <TextField
      // With the decimal sign of the language; no grouping, so what is shown can be entered again.
      value={text ?? value.toLocaleString(language, { maximumFractionDigits: 2, useGrouping: false })}
      onChange={(next) => {
        setRefused(false);
        setText(next);
      }}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
      isDisabled={isDisabled}
      isInvalid={refused}
      inputMode="decimal"
      fullWidth
    >
      <Label>{label}</Label>
      <Input />
      {description && <Description>{description}</Description>}
      {refused && refusal && <FieldError>{refusal}</FieldError>}
    </TextField>
  );
}
