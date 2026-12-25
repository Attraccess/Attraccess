// A number that takes effect when it is entered: typing "1" of "150" must not resize anything yet.
import { useState } from 'react';
import { Input, Label, TextField } from '@heroui/react';

export function NumberInput({
  label,
  value,
  onCommit,
  isDisabled,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  isDisabled?: boolean;
}) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const parsed = Number(text?.replace(',', '.'));
    if (text !== null && text.trim() !== '' && Number.isFinite(parsed)) onCommit(parsed);
    setText(null);
  };
  return (
    <TextField
      value={text ?? String(Math.round(value * 100) / 100)}
      onChange={setText}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
      isDisabled={isDisabled}
      inputMode="decimal"
      fullWidth
    >
      <Label>{label}</Label>
      <Input />
    </TextField>
  );
}
