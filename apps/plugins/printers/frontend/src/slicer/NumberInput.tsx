// A number that takes effect when it is entered: typing "1" of "150" must not resize anything yet.
import { useState } from 'react';
import { Description, Input, Label, TextField } from '@heroui/react';
import { usePrinterTranslations } from '../i18n';

export function NumberInput({
  label,
  value,
  onCommit,
  isDisabled,
  description,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  isDisabled?: boolean;
  description?: string;
}) {
  const { language } = usePrinterTranslations();
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const parsed = Number(text?.replace(',', '.'));
    if (text !== null && text.trim() !== '' && Number.isFinite(parsed)) onCommit(parsed);
    setText(null);
  };
  return (
    <TextField
      // With the decimal sign of the language; no grouping, so what is shown can be entered again.
      value={text ?? value.toLocaleString(language, { maximumFractionDigits: 2, useGrouping: false })}
      onChange={setText}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
      isDisabled={isDisabled}
      inputMode="decimal"
      fullWidth
    >
      <Label>{label}</Label>
      <Input />
      {description && <Description>{description}</Description>}
    </TextField>
  );
}
