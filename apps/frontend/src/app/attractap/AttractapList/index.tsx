import { pairedReadersOnly } from '../cardWriting';
import { isReaderStale } from '../readerStaleness';
import { CpuIcon, LogsIcon } from 'lucide-react';
import { AttractapEditor } from '../AttractapEditor/AttractapEditor';
import { ReadersToPair } from '../pairing/ReadersToPair';
import { AttractapHardwareSetup } from '../HardwareSetup/index';
import { WebSerialConsole } from '../HardwareSetup/WebSerialConsole/index';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { PageAction, PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  useDeleteReader,
  useGetActiveSecureConversion,
  useGetFirmwares,
  useGetReaders,
  useGetReadersToPair,
  useGetLicenseInformation,
  UseGetReadersKeyFn,
  UseGetReadersToPairKeyFn,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import { useNow } from '../../../hooks/useNow';
import { useAuth } from '../../../hooks/useAuth';
import { AttractapReadersTable } from './AttractapReadersTable';
import de from './de.json';
import en from './en.json';

export function AttractapList() {
  const { t } = useTranslations({
    de,
    en,
  });

  const { data: license } = useGetLicenseInformation();

  const { data: firmwares } = useGetFirmwares();

  const { data: allReaders, error: readersError } = useGetReaders({}, undefined, {
    refetchInterval: 5000,
  });

  // The installation runs at most one "Secure this reader" conversion; its reader gets a step chip.
  const { hasPermission } = useAuth();
  const { data: activeConversion } = useGetActiveSecureConversion({}, undefined, {
    enabled: hasPermission('system.settings.manage'),
    refetchInterval: 5000,
  });
  const conversion = activeConversion?.conversion ?? null;

  // Readers that are not paired yet come from their own list and are shown in the pairing card only.
  const { data: readersToPair } = useGetReadersToPair({}, undefined, { refetchInterval: 5000 });

  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const { mutateAsync: deleteReader } = useDeleteReader(undefined, {
    onSuccess: () => {
      // The deleted record can be in either list.
      queryClient.invalidateQueries({ queryKey: UseGetReadersKeyFn() });
      queryClient.invalidateQueries({ queryKey: UseGetReadersToPairKeyFn() });
    },
    onError: (error) => {
      if (toast.licenseRefusal(error)) return;
      toast.error({ title: t('error.deleteReader'), description: (error as Error).message });
    },
  });

  const [openedReaderEditor, setOpenedReaderEditor] = useState<number | null>(null);

  // `?editReader=ID`: after a reader was paired from a link the settings open right away.
  const [searchParams, setSearchParams] = useSearchParams();
  const editReaderParam = searchParams.get('editReader');
  useEffect(() => {
    if (editReaderParam === null || !allReaders) return;
    const reader = allReaders.find((r) => r.id === Number(editReaderParam));
    if (reader?.pairingState === 'paired') setOpenedReaderEditor(reader.id);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('editReader');
        return next;
      },
      { replace: true },
    );
  }, [editReaderParam, allReaders, setSearchParams]);

  useEffect(() => {
    if (readersError && !toast.licenseRefusal(readersError)) {
      toast.error({
        title: t('error.fetchReaders'),
        description: (readersError as Error).message,
      });
    }
  }, [readersError, t, toast]);

  const now = useNow();

  const { stale: staleReaders, active: activeReaders } = useMemo(() => {
    const stale = [];
    const active = [];
    // Readers that are not paired are only listed in the Not paired card until they are paired.
    for (const reader of pairedReadersOnly(allReaders)) {
      if (isReaderStale(reader, now)) {
        stale.push(reader);
      } else {
        active.push(reader);
      }
    }

    return { stale, active };
  }, [allReaders, now]);
  const noPairedReaders = allReaders !== undefined && activeReaders.length + staleReaders.length === 0;

  if (license && !license.modules.includes('attractap')) {
    return null;
  }

  return (
    <>
      <AttractapHardwareSetup
        openDeviceSettings={(deviceId, justPaired) => {
          // A reader can only be edited once it is paired. One approved a moment ago is not in this list yet.
          const reader = allReaders?.find((r) => r.id === Number(deviceId));
          if (justPaired || reader?.pairingState === 'paired') setOpenedReaderEditor(Number(deviceId));
          else toast.info({ title: t('pairFirst') });
        }}
      >
        {(onOpenHardwareSetup) => (
          <WebSerialConsole>
            {(onOpenSerialConsole) => (
              <PageHeader
                title={t('page.title')}
                actions={
                  [
                    {
                      key: 'serial-console',
                      label: t('page.actions.openSerialConsole'),
                      icon: <LogsIcon className="w-4 h-4" />,
                      onPress: onOpenSerialConsole,
                      dataCy: 'attractap-list-open-console-button',
                    },
                    {
                      key: 'hardware-setup',
                      label: t('page.actions.openHardwareSetup'),
                      icon: <CpuIcon className="w-4 h-4" />,
                      onPress: onOpenHardwareSetup,
                      dataCy: 'attractap-list-open-flasher-button',
                    },
                  ] satisfies PageAction[]
                }
              />
            )}
          </WebSerialConsole>
        )}
      </AttractapHardwareSetup>

      <AttractapEditor
        readerId={openedReaderEditor ?? undefined}
        isOpen={openedReaderEditor !== null}
        onCancel={() => setOpenedReaderEditor(null)}
        onSave={() => setOpenedReaderEditor(null)}
      />

      <div className="flex flex-col gap-4">
        <ReadersToPair readers={readersToPair ?? []} onPaired={setOpenedReaderEditor} />
        {(['active', 'stale'] as const).map((kind) => (
          <AttractapReadersTable
            key={kind}
            kind={kind}
            readers={kind === 'active' ? activeReaders : staleReaders}
            firmwares={firmwares}
            conversion={conversion}
            showEmptyHint={kind === 'active' && noPairedReaders}
            onEdit={setOpenedReaderEditor}
            onDelete={(readerId) => deleteReader({ path: { readerId } })}
          />
        ))}
      </div>
    </>
  );
}
