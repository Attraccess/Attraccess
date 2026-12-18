import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Spinner, Tabs } from '@heroui/react';
import { useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMatterTranslations } from '../i18n';
import { MatterConnectionScope } from '../MatterConnectionScope';
import { MatterDegradedBanner } from '../MatterDegradedBanner';
import { MatterFabricSetupBanner } from '../fabric-setup/MatterFabricSetupBanner';
import { MATTER_SETTINGS_TAB_PARAM } from '../matterPaths';
import { useMatterPermissions } from '../permissions';
import { MATTER_SETTINGS_TABS } from './matterSettingsTabs';
import { MatterSettingsTabPicker } from './MatterSettingsTabPicker';

/**
 * The plugin's section on the host's Settings page: the overviews that are about Matter as a whole (network and
 * fabric, Thread, the connection to the sidecar, batteries, health, software). The devices themselves are on the host's
 * device pages. A user sees the tabs their permissions allow; the open tab is the `matterTab` URL param, so a link (the
 * health cards, the old `/matter/...` addresses) lands on it. Each tab loads its own data, so one failing request never
 * blanks the others. Until the host has pushed the auth state, the section only loads.
 */
export function MatterAdminSettings() {
  const { t } = useMatterTranslations();
  const permissions = useMatterPermissions();
  const [params, setParams] = useSearchParams();
  const visible = useMemo(() => MATTER_SETTINGS_TABS.filter((tab) => tab.isVisible(permissions)), [permissions]);
  const requested = params.get(MATTER_SETTINGS_TAB_PARAM);
  const active = visible.find((tab) => tab.key === requested) ?? visible[0];

  // A link that names a tab (the health cards, the old `/matter/...` addresses) lands on the section, which is far down
  // the Settings page. Only when it opens, not when the tab is changed here.
  const root = useRef<HTMLDivElement>(null);
  const isLinked = useRef(requested !== null);
  const isReady = permissions.known && active !== undefined;
  useEffect(() => {
    if (isReady && isLinked.current) {
      isLinked.current = false;
      root.current?.scrollIntoView?.({ block: 'start' });
    }
  }, [isReady]);

  if (!permissions.known) return <Spinner data-cy="matter-page-loading" />;
  if (!active) {
    return (
      <StatusAlert status="default" title={t('page.noDeviceAccess')} data-cy="matter-no-device-access">
        {t('page.noDeviceAccessText')}
      </StatusAlert>
    );
  }

  const select = (key: string | number) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set(MATTER_SETTINGS_TAB_PARAM, String(key));
        return next;
      },
      { replace: true },
    );
  const onInfrastructure = active.key === 'infrastructure';
  const Content = active.Content;
  return (
    <MatterConnectionScope settingsActive={onInfrastructure} pollFabric={active.key !== 'network'}>
      <div ref={root} className="mt:flex mt:min-w-0 mt:flex-col mt:gap-4" data-cy="matter-page">
        <MatterDegradedBanner permissions={permissions} onInfrastructure={onInfrastructure} />
        <MatterFabricSetupBanner permissions={permissions} hidden={active.key === 'network' || onInfrastructure} />
        <div className="mt:sm:hidden">
          <MatterSettingsTabPicker
            tabs={visible.map((tab) => ({ key: tab.key, label: t(`tabs.${tab.key}`) }))}
            selectedKey={active.key}
            onSelect={select}
            aria-label={t('tabs.label')}
          />
        </div>
        <Tabs selectedKey={active.key} onSelectionChange={select} data-cy="matter-tabs">
          {/* Below `sm` the picker above stands in for the tab row, which does not fit there. */}
          <Tabs.ListContainer className="mt:hidden mt:sm:block">
            <Tabs.List aria-label={t('tabs.label')}>
              {visible.map((tab) => (
                <Tabs.Tab
                  key={tab.key}
                  id={tab.key}
                  className="mt:whitespace-nowrap"
                  data-cy={`matter-tab-${tab.key}-link`}
                >
                  <span className="mt:flex mt:items-center mt:gap-2">
                    {tab.icon}
                    {t(`tabs.${tab.key}`)}
                  </span>
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
          <Tabs.Panel id={active.key} className="mt:min-w-0 mt:pt-4">
            <div className="mt:min-w-0" data-cy={`matter-tab-${active.key}`}>
              <Content />
            </div>
          </Tabs.Panel>
        </Tabs>
      </div>
    </MatterConnectionScope>
  );
}
