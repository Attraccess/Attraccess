import { useState } from 'react';
import { Tabs } from '@heroui/react';
import { PageHeader, useTranslations, TabsListContainer } from '@attraccess/plugins-frontend-ui';
import { useModuleLicense } from '../../components/licenseRefusal/useModuleLicense';
import { RfidKeychainCard } from './RfidKeychainCard';
import { SmartPlugCover } from './SmartPlugCover';
import { DEFAULT_CARD_LABEL } from './download';
import { DEFAULT_PLUG_CONFIG, type PlugConfig } from './smartPlugConfig';
import de from './de.json';
import en from './en.json';

export default function PrintablesPage() {
  const { t } = useTranslations({ de, en });
  // Only the selected panel is mounted, so a model's render worker starts when its tab opens.
  // The settings live here instead, so switching tabs and back keeps them.
  const [label, setLabel] = useState(DEFAULT_CARD_LABEL);
  // The card is for the RFID stickers of Attractaps.
  const attractap = useModuleLicense('attractap').status;
  const hasCard = attractap !== 'missing';
  const [plugConfig, setPlugConfig] = useState<PlugConfig>(DEFAULT_PLUG_CONFIG);

  return (
    <div>
      <PageHeader title={t('pageTitle')} subtitle={t('pageSubtitle')} />
      {/* Not before the license is known: the first tab depends on it, and each tab starts a render worker. */}
      {attractap !== 'loading' && (
        <Tabs defaultSelectedKey={hasCard ? 'rfid-keychain-card' : 'smart-plug-cover'} className="max-w-[1050px]">
          <TabsListContainer>
            <Tabs.List aria-label={t('modelSelection')}>
              {hasCard && (
                <Tabs.Tab
                  id="rfid-keychain-card"
                  data-cy="printables-tab-rfid-keychain-card"
                  className="whitespace-nowrap"
                >
                  {t('cardTitle')}
                  <Tabs.Indicator />
                </Tabs.Tab>
              )}
              <Tabs.Tab id="smart-plug-cover" data-cy="printables-tab-smart-plug-cover" className="whitespace-nowrap">
                {t('plugTitle')}
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </TabsListContainer>
          {hasCard && (
            <Tabs.Panel id="rfid-keychain-card" className="pt-5">
              <RfidKeychainCard label={label} onLabelChange={setLabel} />
            </Tabs.Panel>
          )}
          <Tabs.Panel id="smart-plug-cover" className="pt-5">
            <SmartPlugCover config={plugConfig} onConfigChange={setPlugConfig} />
          </Tabs.Panel>
        </Tabs>
      )}
    </div>
  );
}
