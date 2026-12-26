import { useListRoles } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Select } from '../../../../components/select/index';
import en from './en.json';
import de from './de.json';

/** Which CSV columns hold the email, the username and (optionally) the first name, last name and role key. */
export interface CsvColumnMapping {
  emailKey?: string;
  usernameKey?: string;
  firstNameKey?: string;
  lastNameKey?: string;
  roleKeyColumn?: string;
}

// A column name without spaces would run under the dropdown arrow on a phone.
const LONG_HEADER_WRAPS = 'min-w-0 wrap-anywhere';

interface CsvFieldMappingProps {
  csvHeaders: string[];
  mapping: CsvColumnMapping;
  isDisabled?: boolean;
  onChange: (change: Partial<CsvColumnMapping>) => void;
}

export function CsvFieldMapping({ csvHeaders, mapping, isDisabled, onChange }: Readonly<CsvFieldMappingProps>) {
  const { t } = useTranslations({ en, de });
  const { data: availableRoles } = useListRoles();
  // Trimmed headers can be equal or empty, but the choices need different keys. An empty one means "none".
  const headerItems = [...new Set(csvHeaders)].filter(Boolean).map((header) => ({ label: header, key: header }));

  return (
    <>
      <Select
        label={t('inputs.fieldMapping.email')}
        isDisabled={isDisabled}
        value={mapping.emailKey ?? ''}
        valueClassName={LONG_HEADER_WRAPS}
        onChange={(emailKey) => onChange({ emailKey })}
        items={headerItems}
        isRequired
      />

      <Select
        label={t('inputs.fieldMapping.username')}
        isDisabled={isDisabled}
        value={mapping.usernameKey ?? ''}
        valueClassName={LONG_HEADER_WRAPS}
        onChange={(usernameKey) => onChange({ usernameKey })}
        items={headerItems}
        isRequired
      />

      {csvHeaders.length > 0 && (
        <>
          <Select
            label={t('inputs.fieldMapping.firstName')}
            isDisabled={isDisabled}
            value={mapping.firstNameKey ?? ''}
            valueClassName={LONG_HEADER_WRAPS}
            onChange={(v) => onChange({ firstNameKey: v || undefined })}
            items={[{ label: '—', key: '' }, ...headerItems]}
          />
          <Select
            label={t('inputs.fieldMapping.lastName')}
            isDisabled={isDisabled}
            value={mapping.lastNameKey ?? ''}
            valueClassName={LONG_HEADER_WRAPS}
            onChange={(v) => onChange({ lastNameKey: v || undefined })}
            items={[{ label: '—', key: '' }, ...headerItems]}
          />
        </>
      )}

      {csvHeaders.length > 0 && (availableRoles ?? []).length > 0 && (
        <Select
          label={t('inputs.fieldMapping.roleKeyColumn')}
          isDisabled={isDisabled}
          value={mapping.roleKeyColumn ?? ''}
          valueClassName={LONG_HEADER_WRAPS}
          onChange={(v) => onChange({ roleKeyColumn: v || undefined })}
          items={[{ label: '—', key: '' }, ...headerItems]}
        />
      )}
    </>
  );
}
