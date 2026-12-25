// The add page of "3D printer": printers found on the network first, the brands only when yours is not among them.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { Button, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { RefreshCwIcon } from 'lucide-react';
import { discoverPrinters, fetchSetup, type DriverSetup, type FoundPrinter } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { localized } from '../shared/format';
import type { FieldValues } from '../shared/PrinterFields';
import { AddForm } from './AddForm';

interface Chosen {
  driver: DriverSetup;
  values: FieldValues;
  name: string;
}

const foundId = (found: FoundPrinter) => `${found.driver}:${found.host}:${found.port ?? ''}`;

export function AddPrinter({ onAdded, onCancel }: { onAdded: (deviceId: string) => void; onCancel: () => void }) {
  const { t, language } = usePrinterTranslations();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [manual, setManual] = useState(false);
  const setup = useQuery({ queryKey: ['printers', 'setup'], queryFn: fetchSetup });
  const found = useQuery({
    queryKey: ['printers', 'discover'],
    queryFn: discoverPrinters,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  if (!setup.data)
    return setup.isError ? <StatusAlert status="danger" title={errorText(setup.error, language)} /> : <Spinner />;
  if (chosen)
    return (
      <AddForm
        key={`${chosen.driver.id}:${chosen.values.host ?? ''}`}
        driver={chosen.driver}
        initialValues={chosen.values}
        initialName={chosen.name}
        onAdded={onAdded}
        onBack={() => setChosen(null)}
      />
    );

  if (manual)
    return (
      <div className="pr:flex pr:flex-col pr:gap-4">
        <p className="pr:text-sm pr:text-muted">{t('add.chooseBrand')}</p>
        <SelectableCardList
          aria-label={t('add.chooseBrand')}
          selectionMode="single"
          selectedId={null}
          items={setup.data}
          getItemId={(driver) => driver.id}
          getItemTextValue={(driver) => driver.name}
          getItemDataCy={(driver) => `printers-brand-${driver.id}`}
          renderItem={(driver) => (
            <>
              <span className="pr:font-medium">{driver.name}</span>
              <span className="pr:text-sm pr:text-muted">{localized(driver.description, language)}</span>
            </>
          )}
          onSelectionChange={(id) => {
            const driver = setup.data.find((item) => item.id === id);
            if (driver) setChosen({ driver, values: {}, name: '' });
          }}
        />
        <div className="pr:flex pr:justify-end">
          <Button variant="secondary" onPress={() => setManual(false)}>
            {t('common.back')}
          </Button>
        </div>
      </div>
    );

  const printers = found.data ?? [];
  return (
    <div className="pr:flex pr:flex-col pr:gap-4">
      <div className="pr:flex pr:flex-wrap pr:items-center pr:justify-between pr:gap-2">
        <h2 className="pr:font-semibold">{t('add.found')}</h2>
        <Button
          size="sm"
          variant="tertiary"
          onPress={() => void found.refetch()}
          isDisabled={found.isFetching}
          data-cy="printers-search-again"
        >
          <RefreshCwIcon className="pr:size-4" /> {t('add.searchAgain')}
        </Button>
      </div>
      {found.isFetching ? (
        <div className="pr:flex pr:items-center pr:gap-2 pr:text-sm pr:text-muted">
          <Spinner size="sm" /> {t('add.searching')}
        </div>
      ) : printers.length === 0 ? (
        <StatusAlert
          status={found.isError ? 'danger' : 'accent'}
          title={t(found.isError ? 'add.failed' : 'add.none')}
          data-cy="printers-none-found"
        >
          {found.isError ? errorText(found.error, language) : t('add.noneHint')}
        </StatusAlert>
      ) : (
        <SelectableCardList
          aria-label={t('add.found')}
          selectionMode="single"
          selectedId={null}
          items={printers}
          getItemId={foundId}
          getItemTextValue={(printer) => printer.name}
          getItemDataCy={(printer) => `printers-found-${printer.driver}`}
          renderItem={(printer) => (
            <>
              <span className="pr:font-medium">{printer.name}</span>
              <span className="pr:text-sm pr:text-muted">
                {[setup.data.find((driver) => driver.id === printer.driver)?.name, printer.model, printer.host]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </>
          )}
          onSelectionChange={(id) => {
            const printer = printers.find((item) => foundId(item) === id);
            const driver = setup.data.find((item) => item.id === printer?.driver);
            if (printer && driver)
              setChosen({
                driver,
                name: printer.name,
                values: {
                  host: printer.host,
                  port: printer.port === null ? '' : String(printer.port),
                  serial: printer.serial ?? '',
                },
              });
          }}
        />
      )}
      <div className="pr:flex pr:flex-wrap pr:justify-between pr:gap-2">
        <Button variant="secondary" onPress={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button
          variant={printers.length === 0 && !found.isFetching ? 'primary' : 'secondary'}
          onPress={() => setManual(true)}
          data-cy="printers-not-listed"
        >
          {t('add.notListed')}
        </Button>
      </div>
    </div>
  );
}
