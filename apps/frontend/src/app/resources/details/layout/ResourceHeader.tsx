import { PageAction, PageHeader } from '@attraccess/plugins-frontend-ui';
import { Resource } from '@attraccess/react-query-client';
import { ShapesIcon } from 'lucide-react';
import { filenameToUrl } from '../../../../api';
import { FactsLine } from '../overview/components/FactsLine';
import { StatusChip } from '../overview/components/StatusChip';
import { StatusDetail } from '../overview/components/StatusDetail';
import { useOverviewSections } from '../overview/model/useOverviewSections';
import { useMorphName } from '../../../../utils/page-transitions/useMorphName';

interface Props {
  resource: Resource;
  actions: PageAction[];
  moreActionsLabel: string;
}

/** Name, status and facts. On phones the name lives in the app bar, so status and facts sit below it. */
export function ResourceHeader({ resource, actions, moreActionsLabel }: Readonly<Props>) {
  const { isPhone } = useOverviewSections();
  const morph = useMorphName(resource.id);

  const title = isPhone ? (
    resource.name
  ) : (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      {resource.name} <StatusChip resourceId={resource.id} />
    </span>
  );

  const subtitle = isPhone ? (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip resourceId={resource.id} />
        <StatusDetail resourceId={resource.id} />
      </div>
      <FactsLine compact />
    </div>
  ) : (
    <div className="flex flex-col gap-1.5">
      {resource.description && <span>{resource.description}</span>}
      <FactsLine />
    </div>
  );

  return (
    // On phones the ⋮ menu stays beside the status instead of taking a row of its own.
    <div className="max-md:[&>div]:flex-nowrap">
      <PageHeader
        title={title}
        // The placeholder icon only costs width on a phone, where price and next booking then share a line.
        icon={!resource.imageFilename && !isPhone && <ShapesIcon className="w-6 h-6" />}
        thumbnailSrc={resource.imageFilename ? filenameToUrl(resource.imageFilename) : undefined}
        thumbnailAlt={resource.name}
        thumbnailTransitionName={morph.thumbnail}
        titleTransitionName={morph.title}
        subtitle={subtitle}
        backTo="/resources"
        actions={actions}
        maxVisibleActions={0}
        moreActionsLabel={moreActionsLabel}
        noMargin
      />
    </div>
  );
}
