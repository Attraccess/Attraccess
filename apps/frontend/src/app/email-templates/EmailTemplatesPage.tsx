import { useEmailTemplateControllerFindAll } from '@attraccess/react-query-client';
import { Chip } from '@heroui/react';
import { Mail, Pencil } from 'lucide-react';
import {
  DataTable,
  DataTableColumn,
  PageHeader,
  TableRowActions,
  useTranslations,
  useDataTableQuery,
} from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';

import en from './en.json';
import de from './de.json';
import { useCallback, useMemo } from 'react';
import { useLicensedModules } from '../../components/licenseRefusal/useLicensedModules';
import { emailTemplateModule } from './emailTemplateModule';

interface TemplateItem {
  key: string;
  pluginName: string | undefined;
  type: string;
  subject: string;
}

export function EmailTemplatesPage() {
  const { t, language } = useTranslations({ en, de });
  const navigate = useNavigate();
  // The Email settings section — these editors are sub-routes of it and navigate to its siblings.
  const basePath = '/settings/email';

  const templatesQuery = useEmailTemplateControllerFindAll();
  const { data: emailTemplates } = templatesQuery;
  const templatesState = useDataTableQuery(templatesQuery);
  const { isModuleLicensed } = useLicensedModules();

  const editorPath = useCallback((type: string) => `${basePath}/templates/${type}`, [basePath]);
  const openEditor = useCallback((type: string) => navigate(editorPath(type)), [navigate, editorPath]);

  const tableItems = useMemo(() => {
    const offered = (emailTemplates ?? []).filter((item) => {
      const module = emailTemplateModule(item.type);
      return !module || isModuleLicensed(module);
    });
    const items: TemplateItem[] = offered.map((item) => ({
      key: item.type,
      pluginName: item.plugin?.name,
      // Core templates are named by the app's own translations, plugin templates by the plugin's label.
      type: item.plugin ? item.plugin.label[language === 'de' ? 'de' : 'en'] : t(`templateTypes.${item.type}`),
      subject: item.subject,
    }));
    // Core templates first, then each plugin's templates together under the plugin's name.
    const core = items.filter((item) => !item.pluginName);
    const fromPlugins = items
      .filter((item) => item.pluginName)
      .sort((a, b) => (a.pluginName as string).localeCompare(b.pluginName as string) || a.type.localeCompare(b.type));
    return [...core, ...fromPlugins];
  }, [emailTemplates, t, language, isModuleLicensed]);

  const columns: DataTableColumn<TemplateItem>[] = [
    {
      id: 'type',
      header: t('columns.type'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (item) => item.type,
      searchValue: (item) => [item.type, item.pluginName],
      cell: (item) => (
        <>
          {item.type}
          {item.pluginName && (
            <Chip size="sm" variant="soft" className="ml-2" data-cy="email-template-plugin-chip">
              {t('pluginChip', { plugin: item.pluginName })}
            </Chip>
          )}
        </>
      ),
    },
    {
      id: 'subject',
      header: t('columns.subject'),
      sortable: true,
      searchable: true,
      sortValue: (item) => item.subject,
      cell: (item) => item.subject,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (item) => (
        <TableRowActions
          itemName={item.type}
          actions={[{ key: 'edit', label: t('editButton'), icon: Pencil, onPress: () => openEditor(item.key) }]}
        />
      ),
    },
  ];

  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} icon={<Mail className="w-6 h-6" />} backTo={basePath} />

      <DataTable
        aria-label={t('table.ariaLabel')}
        columns={columns}
        rows={tableItems}
        {...templatesState}
        getRowId={(item) => item.key}
        search
        getRowHref={(item) => editorPath(item.key)}
      />
    </>
  );
}
