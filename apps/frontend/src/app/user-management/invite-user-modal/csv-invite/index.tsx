import { Alert, AlertContent, AlertDescription, AlertIndicator } from '@heroui/react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { useCallback, useState } from 'react';
import { CsvInviteUploadDto, useInviteUsersFromCsv, ApiError, useFindManyKey } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../components/toastProvider';
import { useQueryClient } from '@tanstack/react-query';
import type { CsvRowError } from './csvRowErrors';
import { useCsvPreview } from './useCsvPreview';
import { CsvColumnMapping, CsvFieldMapping } from './CsvFieldMapping';
import { CsvPreviewTable } from './CsvPreviewTable';
import { CsvRowErrorsTable } from './CsvRowErrorsTable';
import { clearMissingColumns, CsvColumnChoices } from './csvColumnChoices';

export interface Props {
  onSuccess?: () => void;
  onError?: (error: ApiError) => void;
}

function pickCsvFile(onPicked: (file: File | null) => void) {
  const file = document.createElement('input') as HTMLInputElement;
  file.type = 'file';
  file.accept = '.csv';
  file.onchange = (e) => onPicked((e.target as HTMLInputElement).files?.[0] || null);
  file.click();
}

export function CsvInvite({ onSuccess, onError }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [{ mapping, cleared }, setChoices] = useState<CsvColumnChoices>({ mapping: {}, cleared: [] });
  const keepColumnsOf = useCallback(
    (headers: string[]) => setChoices((choices) => clearMissingColumns(choices.mapping, headers)),
    [],
  );
  const { csvHeaders, previewRows } = useCsvPreview(selectedFile, keepColumnsOf);
  const [rowErrors, setRowErrors] = useState<CsvRowError[]>([]);
  const [ignoredRows, setIgnoredRows] = useState<number[]>([]);

  /** Errors and skipped rows belong to one file read with one mapping. */
  const forgetRowErrors = useCallback(() => {
    setRowErrors([]);
    setIgnoredRows([]);
  }, []);

  // A cleared choice is named until it is made again: without the role column, nobody would get a role.
  const stillCleared = cleared.filter((key) => !mapping[key]);

  // Row 0 is a problem with the whole file, which cannot be skipped (the server rejects it).
  const hasFileError = rowErrors.some((error) => error.row === 0);

  const { mutate: inviteUsers, isPending } = useInviteUsersFromCsv(undefined, {
    onSuccess: () => {
      forgetRowErrors();
      toast.success({
        title: t('success.title'),
        description: t('success.description'),
      });
      queryClient.invalidateQueries({
        queryKey: [useFindManyKey],
      });
      onSuccess?.();
    },
    onError: (error) => {
      const apiError = error as ApiError;
      const body = apiError?.body as { errors?: CsvRowError[] };
      setRowErrors(body?.errors ?? []);
      onError?.(apiError);
    },
  });

  const submit = useCallback(
    (options?: { ignoreFailed?: boolean }) => {
      const { emailKey, usernameKey, firstNameKey, lastNameKey, roleKeyColumn } = mapping;
      if (!selectedFile || !emailKey || !usernameKey) {
        toast.error({
          title: t('errors.missingConfig.title'),
          description: t('errors.missingConfig.description'),
        });
        return;
      }

      const rowsToIgnore = options?.ignoreFailed
        ? Array.from(new Set([...ignoredRows, ...rowErrors.map((e) => e.row)]))
        : ignoredRows;

      if (options?.ignoreFailed) {
        setIgnoredRows(rowsToIgnore);
      }

      const formData: CsvInviteUploadDto = {
        file: selectedFile,
        config: {
          emailKey,
          usernameKey,
          ignoredRows: rowsToIgnore,
          ...(firstNameKey ? { firstNameKey } : {}),
          ...(lastNameKey ? { lastNameKey } : {}),
          ...(roleKeyColumn ? { roleKeyColumn } : {}),
        },
      };

      inviteUsers({ body: formData });
    },
    [ignoredRows, inviteUsers, mapping, rowErrors, selectedFile, t, toast],
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Locked while an invite runs: its refusal lists rows of this file, read with this mapping. */}
      <Button
        variant="secondary"
        isDisabled={isPending}
        onPress={() =>
          pickCsvFile((file) => {
            setSelectedFile(file);
            setChoices((choices) => ({ ...choices, cleared: [] }));
            forgetRowErrors();
          })
        }
      >
        {selectedFile ? selectedFile.name : t('inputs.file')}
      </Button>

      {stillCleared.length > 0 && (
        <Alert status="warning">
          <AlertIndicator />
          <AlertContent>
            <AlertDescription>
              {t('clearedColumns.warning', {
                fields: stillCleared.map((key) => t(`clearedColumns.fields.${key}`)).join(', '),
              })}
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}

      <CsvFieldMapping
        csvHeaders={csvHeaders}
        mapping={mapping}
        isDisabled={isPending}
        onChange={(change) => {
          const next = { ...mapping, ...change };
          if ((Object.keys(change) as (keyof CsvColumnMapping)[]).some((key) => next[key] !== mapping[key])) {
            forgetRowErrors();
          }
          setChoices((choices) => ({ ...choices, mapping: next }));
        }}
      />

      <CsvPreviewTable
        csvHeaders={csvHeaders}
        previewRows={previewRows}
        usernameKey={mapping.usernameKey}
        emailKey={mapping.emailKey}
        firstNameKey={mapping.firstNameKey}
        lastNameKey={mapping.lastNameKey}
      />

      {rowErrors.length > 0 && <CsvRowErrorsTable rowErrors={rowErrors} />}

      <div className="flex flex-wrap justify-end w-full gap-2">
        {rowErrors.length > 0 && !hasFileError && (
          <Button
            variant="secondary"
            // The German label is wider than a phone: let it take two lines.
            className="h-auto min-h-10 whitespace-normal py-2 md:min-h-9"
            onPress={() => submit({ ignoreFailed: true })}
            isPending={isPending}
          >
            {t('actions.inviteIgnore')}
          </Button>
        )}
        <Button variant="primary" onPress={() => submit()} isPending={isPending}>
          {t('actions.invite')}
        </Button>
      </div>
    </div>
  );
}
