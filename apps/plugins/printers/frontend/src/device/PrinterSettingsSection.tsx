import { useQuery } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { fetchPrinter } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { PrinterSettingsForm } from './PrinterSettingsForm';

export function PrinterSettingsSection({ deviceId }: { deviceId: string }) {
  const { language } = usePrinterTranslations();
  const id = Number(deviceId);
  const printer = useQuery({ queryKey: ['printers', 'admin', id], queryFn: () => fetchPrinter(id) });
  if (printer.isError) return <StatusAlert status="danger" title={errorText(printer.error, language)} />;
  if (!printer.data) return <Spinner />;
  return <PrinterSettingsForm printer={printer.data} />;
}
