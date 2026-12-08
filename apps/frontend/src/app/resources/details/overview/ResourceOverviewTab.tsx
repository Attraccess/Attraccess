// Overview tab: the action card first, everything else as section cards, summaries and the manager region
// FEATURE: ATT-1555 resource page redesign
import { useOverviewSections } from './model/useOverviewSections';
import { DesktopOverview } from './DesktopOverview';
import { PhoneOverview } from './PhoneOverview';

export function ResourceOverviewTab() {
  const { isPhone } = useOverviewSections();
  return isPhone ? <PhoneOverview /> : <DesktopOverview />;
}
