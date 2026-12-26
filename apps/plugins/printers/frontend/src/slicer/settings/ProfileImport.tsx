// OrcaSlicer profiles a manager exported and imports here: printer, process and filament profiles.
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  DataTable,
  StatusAlert,
  TableActionsColumnHeader,
  TableRowActions,
  type DataTableColumn,
} from '@attraccess/plugins-frontend-ui';
import { Trash2Icon, UploadIcon } from 'lucide-react';
import { usePrinterTranslations } from '../../i18n';
import { errorText } from '../../shared/errorText';
import { deleteProfile, fetchImportedProfiles, importProfile, type ImportedProfile } from '../slicerApi';

export const PROFILES_KEY = ['printers', 'slicer-profiles'];
/** What the server takes for one profile. */
const MAX_PROFILE_BYTES = 256 * 1024;

export function ProfileImport() {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  /** One message per file of the last import that was not taken. */
  const [errors, setErrors] = useState<string[]>([]);
  const profiles = useQuery({ queryKey: PROFILES_KEY, queryFn: fetchImportedProfiles });
  const reload = () => client.invalidateQueries({ queryKey: PROFILES_KEY });

  const load = async (files: File[]) => {
    setBusy(true);
    setErrors([]);
    const failed: string[] = [];
    for (const file of files) {
      try {
        if (file.size > MAX_PROFILE_BYTES) throw new Error(t('slicer.profiles.tooLarge'));
        await importProfile(await file.text());
      } catch (failure) {
        failed.push(`${file.name}: ${errorText(failure, language)}`);
      }
    }
    setErrors(failed);
    setBusy(false);
    await reload();
  };

  const columns: DataTableColumn<ImportedProfile>[] = [
    {
      id: 'name',
      header: t('fields.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (profile) => profile.name,
      cell: (profile) => <span className="pr:block pr:break-words">{profile.name}</span>,
    },
    {
      id: 'kind',
      header: t('slicer.profiles.kind'),
      sortable: true,
      // By what is shown, not by the key: the order differs between languages.
      sortValue: (profile) => t(`slicer.profiles.kinds.${profile.kind}`),
      cell: (profile) => t(`slicer.profiles.kinds.${profile.kind}`),
    },
    {
      id: 'actions',
      header: <TableActionsColumnHeader />,
      isActions: true,
      cell: (profile) => (
        <TableRowActions
          itemName={profile.name}
          actions={[
            {
              key: 'delete',
              label: t('files.delete'),
              icon: Trash2Icon,
              tone: 'danger',
              confirm: {
                title: t('slicer.profiles.deleteTitle'),
                message: t('slicer.profiles.deleteText', { name: profile.name }),
              },
              onPress: async () => {
                await deleteProfile(profile.id);
                await reload();
              },
            },
          ]}
        />
      ),
    },
  ];

  return (
    <div className="pr:flex pr:flex-col pr:gap-2">
      <h4 className="pr:text-sm pr:font-semibold">{t('slicer.profiles.title')}</h4>
      <p className="pr:text-sm pr:text-muted">{t('slicer.profiles.help')}</p>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept=".json,application/json"
        data-cy="printers-profile-input"
        onChange={(event) => {
          void load(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      {errors.map((error, index) => (
        <StatusAlert key={index} status="danger" title={error} />
      ))}
      <DataTable
        aria-label={t('slicer.profiles.title')}
        columns={columns}
        rows={profiles.data}
        isLoading={profiles.isLoading}
        search
        pageSize={10}
        urlPrefix="profiles"
        emptyMessage={t('slicer.profiles.empty')}
        toolbar={
          <Button variant="secondary" isPending={busy} onPress={() => input.current?.click()}>
            <UploadIcon className="pr:size-4" /> {t('slicer.profiles.import')}
          </Button>
        }
      />
    </div>
  );
}
