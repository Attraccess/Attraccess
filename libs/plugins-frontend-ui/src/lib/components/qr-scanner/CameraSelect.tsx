import { Label, ListBox, ListBoxItem, Select } from '@heroui/react';
import { useTranslations } from '../../i18n';
import de from './de.json';
import en from './en.json';
import type { Camera } from './useCamera';

/** Chrome adds the USB IDs to a camera's name, as in "FaceTime HD Camera (05ac:8600)". */
const withoutUsbIds = (label: string) => label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '');

/** Chooses between the cameras of the device. Shown only when there is a choice. */
export function CameraSelect({
  cameras,
  selectedId,
  onSelect,
  isDisabled,
}: Readonly<{
  cameras: Camera[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  isDisabled: boolean;
}>) {
  const { t } = useTranslations({ en, de });
  if (cameras.length < 2) return null;
  const named = cameras.map(({ id, label }, index) => ({
    id,
    name: withoutUsbIds(label) || t('cameraNumber', { number: index + 1 }),
  }));
  return (
    <Select
      value={selectedId}
      onChange={(id) => id !== null && onSelect(String(id))}
      isDisabled={isDisabled}
      className="w-full"
      data-cy="qr-scanner-camera"
    >
      <Label>{t('camera')}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {named.map(({ id, name }) => (
            <ListBoxItem key={id} id={id} textValue={name}>
              {name}
              <ListBox.ItemIndicator />
            </ListBoxItem>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
