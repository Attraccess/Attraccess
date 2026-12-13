import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import { useListResourceFlows } from '@attraccess/react-query-client';
import { flowEditorPath } from '../../flows/flowOwner';
import { withAttention } from '../model/attention';
import type { SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { stoppedFlowAttention } from './stoppedFlowAttention';
import { useSettingsLinks } from './useSettingsLinks';

export function useSettingsSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const links = useSettingsLinks(resourceId);
  // The section is only shown to those who may edit the resource, and only they can read its flows.
  const { data: flows } = useListResourceFlows({ path: { resourceId } });
  const state: SectionState = {
    summary: { value: t('settings.count', { number: links.length }), hint: t('settings.hint') },
    link: { label: t('settings.link'), href: `/resources/${resourceId}/settings` },
  };
  return withAttention(
    state,
    stoppedFlowAttention(flows ?? [], { t, pathOf: (flowId) => flowEditorPath({ resourceId, flowId }) }),
  );
}
