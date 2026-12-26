// Which printer the editor shows the file on, and changing it.
import { Card } from '@heroui/react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { usePrinterTranslations } from '../i18n';

export function PrinterBox({
  name,
  onChange,
  isDisabled,
  isPending,
}: {
  name: string;
  onChange: () => void;
  isDisabled: boolean;
  /** Another printer was chosen: the file is saved before it is shown there. */
  isPending: boolean;
}) {
  const { t } = usePrinterTranslations();
  return (
    <Card>
      <Card.Content className="pr:flex pr:flex-row pr:flex-wrap pr:items-center pr:justify-between pr:gap-2">
        <span className="pr:flex pr:min-w-0 pr:flex-col">
          <span className="pr:text-xs pr:text-muted">{t('slicer.printer.label')}</span>
          <span className="pr:font-medium pr:wrap-anywhere">{name}</span>
        </span>
        <Button
          size="sm"
          variant="secondary"
          onPress={onChange}
          isDisabled={isDisabled}
          isPending={isPending}
          data-cy="printers-slicer-change"
        >
          {t('slicer.printer.change')}
        </Button>
      </Card.Content>
    </Card>
  );
}
