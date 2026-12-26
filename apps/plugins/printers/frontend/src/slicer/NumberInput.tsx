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
  signed = false,
}: {
  label: string;
  value: number;
  /** False refuses the number: it stays in the field, marked, and `refusal` says why. */
  onCommit: (value: number) => boolean | void;
  refusal?: string;
  isDisabled?: boolean;
  description?: string;
  /** Takes negative numbers: the number pad of an iPhone has no minus. */
  signed?: boolean;
}) {
  const { language } = usePrinterTranslations();
  /**
   * What is typed, with the handler of that moment: a tap may show another object in this field before the field loses
   * the focus, and the number is not meant for that one.
   */
  const [typed, setTyped] = useState<{ text: string; commit: typeof onCommit } | null>(null);
  const [refused, setRefused] = useState(false);
  const commit = () => {
    if (!typed) return;
    const parsed = Number(typed.text.replace(',', '.'));
    const given = typed.text.trim() !== '' && Number.isFinite(parsed);
    if (given && typed.commit(parsed) === false) return setRefused(true);
    setRefused(false);
    setTyped(null);
  };
  return (
    <TextField
      // With the decimal sign of the language; no grouping, so what is shown can be entered again.
      value={typed?.text ?? value.toLocaleString(language, { maximumFractionDigits: 4, useGrouping: false })}
      onChange={(next) => {
        setRefused(false);
        setTyped({ text: next, commit: onCommit });
      }}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
      isDisabled={isDisabled}
      isInvalid={refused}
      inputMode={signed ? undefined : 'decimal'}
      fullWidth
    >
      <Label>{label}</Label>
      <Input />
      {description && <Description>{description}</Description>}
      {refused && refusal && <FieldError>{refusal}</FieldError>}
    </TextField>
  );
}
