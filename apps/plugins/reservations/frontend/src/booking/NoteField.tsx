import { Label, TextArea, TextField } from '@heroui/react';
import { useReservationsTranslations } from '../i18n';

/** The optional note of a booking. */
export function NoteField({ value, onChange }: Readonly<{ value: string; onChange: (note: string) => void }>) {
  const { t } = useReservationsTranslations();
  return (
    <TextField value={value} onChange={onChange}>
      <Label>{t('booking.note')}</Label>
      <TextArea maxLength={500} rows={2} />
    </TextField>
  );
}
