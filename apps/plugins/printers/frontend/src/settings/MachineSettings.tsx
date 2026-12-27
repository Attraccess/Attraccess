// Machine settings: which printer belongs to this machine, and what it may do there. Changing it needs the
// permission to manage printers.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { fetchPrinter, fetchPrinterList, updatePrinterSettings } from '../api';
import { PrinterSettingsForm } from '../device/PrinterSettingsForm';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import { errorText } from '../shared/errorText';
import { RefreshNotice } from '../shared/RefreshNotice';
import { SlicingSettings } from '../slicer/settings/SlicingSettings';

const NONE = 'none';

export function MachineSettings({ resourceId }: { resourceId: number }) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useQuery({ queryKey: ['printers', 'list'], queryFn: fetchPrinterList, retry: false });
  const current = list.data?.find((printer) => printer.resourceId === resourceId);
  const printer = useQuery({
    queryKey: ['printers', 'admin', current?.id],
    queryFn: () => fetchPrinter(current?.id ?? 0),
    enabled: !!current,
  });

  if (!list.data)
    return list.isError ? <StatusAlert status="accent" title={errorText(list.error, language)} /> : <Spinner />;

  /** A machine has one printer, so the old one has to go first. When the new one is refused, the old one comes back. */
  const assign = async (next: number | null) => {
    if (busy || next === (current?.id ?? null)) return;
    setBusy(true);
    setError(null);
    let removed = false;
    try {
      if (current) {
        await updatePrinterSettings(current.id, { resourceId: null });
        removed = true;
      }
      if (next !== null) await updatePrinterSettings(next, { resourceId });
    } catch (failure) {
      const why = errorText(failure, language);
      if (!current || !removed) setError(why);
      else {
        const restored = await updatePrinterSettings(current.id, { resourceId }).then(
          () => true,
          () => false,
        );
        setError(`${why} ${t(restored ? 'settings.printerKept' : 'settings.printerLost', { name: current.name })}`);
      }
    }
    await client.invalidateQueries({ queryKey: ['printers'] });
    setBusy(false);
  };

  return (
    <div className="pr:flex pr:flex-col pr:gap-4">
      <RefreshNotice error={list.error ?? (printer.data && printer.error)} />
      {list.data.length === 0 && <p className="pr:text-sm pr:text-muted">{t('settings.noPrinters')}</p>}
      <ChoiceSelect
        label={t('settings.printer')}
        description={t('settings.printerHelp')}
        value={current ? String(current.id) : NONE}
        options={[
          { value: NONE, label: t('settings.noPrinter') },
          ...list.data
            .filter((item) => item.resourceId === null || item.resourceId === resourceId)
            .map((item) => ({ value: String(item.id), label: item.name })),
        ]}
        onChange={(value) => void assign(value === NONE ? null : Number(value))}
        isDisabled={busy}
        dataCy="printers-resource-printer"
      />
      {error && <StatusAlert role="alert" status="danger" title={error} />}
      {printer.isError && !printer.data && <StatusAlert status="danger" title={errorText(printer.error, language)} />}
      {printer.data && <PrinterSettingsForm printer={printer.data} withMachine={false} />}
      {current && <SlicingSettings printerId={current.id} />}
    </div>
  );
}
