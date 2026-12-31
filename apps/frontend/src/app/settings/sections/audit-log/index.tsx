import { useState } from 'react';
import { Tabs } from '@heroui/react';
import { useTranslations, TabsListContainer } from '@attraccess/plugins-frontend-ui';
import { AuditEntryDto } from '@attraccess/react-query-client';
import { useAuth } from '../../../../hooks/useAuth';
import { AuditEntryDrawer } from './components/AuditEntryDrawer';
import { AuditLogActivityPanel } from './components/AuditLogActivityPanel';
import { AuditLogExportButton } from './components/AuditLogExportButton';
import { AuditSettingsPanel } from './components/AuditSettingsPanel';
import { AuditSettingsSummary } from './components/AuditSettingsSummary';
import { useAuditEntryColumns } from './components/useAuditEntryColumns';
import { useAuditLogFilterState } from './useAuditLogFilterState';
import en from './en.json';
import de from './de.json';

export function AuditLogSection() {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const canManage = hasPermission('system.settings.manage');
  const [selected, setSelected] = useState<AuditEntryDto | null>(null);
  const columns = useAuditEntryColumns(setSelected);
  const filterState = useAuditLogFilterState(columns);
  const [exportError, setExportError] = useState(false);
  // The list is read again meanwhile, and photos arrive after their entry. An entry that is not listed any more stays.
  const listed = selected && filterState.activity.data?.items.find(({ id }) => id === selected.id);
  if (listed && listed !== selected) setSelected(listed);

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold">{t('title')}</h2>
          <p className="text-sm text-muted">{t('description')}</p>
        </div>
        <AuditLogExportButton filterState={filterState} onExportError={setExportError} />
      </div>
      <AuditSettingsSummary />
      <Tabs defaultSelectedKey="activity">
        <TabsListContainer>
          <Tabs.List aria-label={t('title')}>
            <Tabs.Tab id="activity">
              {t('activity')}
              <Tabs.Indicator />
            </Tabs.Tab>
            {canManage && (
              <Tabs.Tab id="settings">
                {t('settings')}
                <Tabs.Indicator />
              </Tabs.Tab>
            )}
          </Tabs.List>
        </TabsListContainer>
        <AuditLogActivityPanel
          filterState={filterState}
          columns={columns}
          exportError={exportError}
          onInspect={setSelected}
        />
        {canManage && <AuditSettingsPanel />}
      </Tabs>
      <AuditEntryDrawer selected={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
