import { useQuery } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { fetchPrinter } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { RefreshNotice } from '../shared/RefreshNotice';
import { SlicingSettings } from '../slicer/settings/SlicingSettings';
import { PrinterSettingsForm } from './PrinterSettingsForm';

export function PrinterSettingsSection({ deviceId }: { deviceId: string }) {
  const { language } = usePrinterTranslations();
  const id = Number(deviceId);
  const printer = useQuery({ queryKey: ['printers', 'admin', id], queryFn: () => fetchPrinter(id) });
  if (!printer.data)
    return printer.isError ? <StatusAlert status="danger" title={errorText(printer.error, language)} /> : <Spinner />;
  return (
    <div className="pr:flex pr:flex-col pr:gap-8">
      <RefreshNotice error={printer.error} />
      <PrinterSettingsForm printer={printer.data} />
      <SlicingSettings printerId={id} />
    </div>
  );
}
