// The left side of the editor: the plate to work on and, after slicing, its layers.
import type { RefObject } from 'react';
import { Card, Spinner, Tabs } from '@heroui/react';
import { StatusAlert, TabsListContainer } from '@attraccess/plugins-frontend-ui';
import type { JobView, ProjectView, SlicerContext, SliceStats } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { LayerView } from './LayerView';
import { PlateView, type TakePicture } from './PlateView';
import type { PlateEvents, PlateState } from './scene/plateScene';
import { useToolpath } from './useToolpath';

export type PlateSide = 'model' | 'layers';

export function PlatePane({
  project,
  context,
  job,
  result,
  side,
  onSide,
  plate,
  events,
  picture,
  isLoading,
  error,
}: {
  project: ProjectView;
  context: SlicerContext;
  job: JobView | null;
  /** Of the last slice, while it was made from the plate as it stands. */
  result: SliceStats | null;
  side: PlateSide;
  onSide: (side: PlateSide) => void;
  plate: PlateState;
  events: PlateEvents;
  picture: RefObject<TakePicture>;
  /** A model of the plate is still on its way. */
  isLoading: boolean;
  /** Why a model cannot be shown. */
  error: unknown;
}) {
  const { t, language } = usePrinterTranslations();
  const showLayers = side === 'layers' && !!result;
  const path = useToolpath(project.printerId, project.id, job?.id ?? null, showLayers);
  // The tabs stay when a change outdates the result: without them the plate would jump from under a drag.
  const tabs = job?.state === 'done' && !!job.stats;

  return (
    <div className="pr:flex pr:min-w-0 pr:flex-col pr:gap-2 pr:xl:sticky pr:xl:top-4 pr:xl:flex-1">
      {tabs && (
        <Tabs
          selectedKey={showLayers ? 'layers' : 'model'}
          disabledKeys={result ? [] : ['layers']}
          onSelectionChange={(key) => onSide(key as PlateSide)}
        >
          <TabsListContainer>
            <Tabs.List aria-label={t('slicer.check.view')}>
              <Tabs.Tab id="model">
                {t('slicer.check.model')}
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="layers">
                {t('slicer.check.layersTab')}
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </TabsListContainer>
        </Tabs>
      )}
      <Card>
        <Card.Content>
          {/* The height sits inside: the card's content flexes and ignores one of its own. */}
          <div className="pr:h-[45vh] pr:min-h-64 pr:xl:h-[70vh]">
            {showLayers && (
              <LayerView
                path={path.data}
                error={path.error}
                volume={context.volume}
                filaments={result.filaments}
                slots={context.slots}
              />
            )}
            {/* Only hidden behind the layers: saving takes the preview picture from it. */}
            <div className="pr:h-full" hidden={showLayers}>
              <PlateView volume={context.volume} picture={picture} state={plate} events={events} />
            </div>
          </div>
        </Card.Content>
      </Card>
      {!showLayers && <p className="pr:text-xs pr:text-muted">{t('slicer.prepare.gestures')}</p>}
      {isLoading && <Spinner />}
      {!!error && <StatusAlert status="danger" title={errorText(error, language)} />}
    </div>
  );
}
