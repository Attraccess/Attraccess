// A number that takes effect when it is entered: typing "1" of "150" must not resize anything yet.
import { useState, type ReactNode } from 'react';
import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { usePrinterTranslations } from '../i18n';
import { FIELD_ROW } from '../shared/ChoiceSelect';

export function NumberInput({
  label,
  shownLabel = label,
  value,
  onCommit,
  isDisabled,
  description,
  refusal,
  signed = false,
  isRow = false,
}: {
  label: string;
  /** The name as it is shown, with marks. */
  shownLabel?: ReactNode;
  value: number;
  /** False refuses the number: it stays in the field, marked, and `refusal` says why. */
  onCommit: (value: number) => boolean | void;
  refusal?: string;
  isDisabled?: boolean;
  description?: string;
  /** Takes negative numbers: the number pad of an iPhone has no minus. */
  signed?: boolean;
  /** The name stands beside the field, not above it. */
  isRow?: boolean;
}) {
  const { language } = usePrinterTranslations();
  /**
   * What is typed, with the handler of that moment: a tap may show another object in this field before the field loses
   * the focus, and the number is not meant for that one.
   */
  const [typed, setTyped] = useState<{ text: string; commit: typeof onCommit } | null>(null);
  /** What the field stood for when the number was refused: once that changes, the refusal is about nothing. */
  const [refusedAt, setRefusedAt] = useState<{ value: number; label: string } | null>(null);
  if (refusedAt && (refusedAt.value !== value || refusedAt.label !== label)) {
    setRefusedAt(null);
    setTyped(null);
  }
  const refused = !!refusedAt;
  const commit = () => {
    if (!typed) return;
    const parsed = Number(typed.text.replace(',', '.'));
    const given = typed.text.trim() !== '' && Number.isFinite(parsed);
    if (given && typed.commit(parsed) === false) return setRefusedAt({ value, label });
    setRefusedAt(null);
    setTyped(null);
  };
  return (
    <TextField
      // With the decimal sign of the language; no grouping, so what is shown can be entered again.
      value={typed?.text ?? value.toLocaleString(language, { maximumFractionDigits: 4, useGrouping: false })}
      onChange={(next) => {
        setRefusedAt(null);
        setTyped({ text: next, commit: onCommit });
      }}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
      isDisabled={isDisabled}
      isInvalid={refused}
      inputMode={signed ? undefined : 'decimal'}
      fullWidth
      className={isRow ? FIELD_ROW : undefined}
    >
      <Label>{shownLabel}</Label>
      <Input />
      {description && <Description>{description}</Description>}
      {refused && refusal && <FieldError>{refusal}</FieldError>}
    </TextField>
  );
}
